import * as THREE from "three";
import { type Actor, Actors } from "../events/actors";
import type { Happening } from "../events/schedule";
import { type AppContext, defineFeature } from "../features/context";
import { Embers } from "../gift/embers";
import { cueHand } from "../hands/cue";
import { pick } from "../math.ts";
import { type Ctx, unseen } from "../npc/common";
import type { Pose } from "../npc/rig";
import { pointAnchor } from "../place/anchors";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { quality } from "../render/quality";
import { season } from "../season";
import type { SimState } from "../sim/types";
import { dressWitch, WitchGear } from "../trulli/gear";
import { type HeatSource, registerHeat } from "../world/heat";
import { Plumes } from "../world/plumes";
import { setThinSolids } from "../world/thinSolids";
import { type Burn, burnAt, eatSausage, EMBERS, LINES, PEOPLE, PILE_R, type Place, ring, SAUSAGE_REACH_M, startHour, WITCHES_AT } from "./rules";
import { Pile } from "./pile";

declare module "../features/context" {
  interface Handles {
    kokko: Kokko;
  }
}

const NEAR_M = 220;
const PEOPLE_NEAR_M = 160;
const HIDE_AT_FIRST_S = 20;
const HEARD_M = 14;
const TALK_EVERY_S = 6;
const COOLS_S = 20;
const SMOKE_UP_M = 4;
const SMOKE_SINKS_M = 3;
const SPARKS_PER_S = 16;
const LIGHT = { up: 2.6, power: 60, reach: 36 };
const NOWHERE_Y = -9999;
const SOLID = "easter-bonfire";
const KEYS = Array.from({ length: WITCHES_AT + PEOPLE.high }, (_, i) => `kokko:${i}`);
const DRESS = KEYS.slice(0, WITCHES_AT).map((_, i) => dressWitch(i));
const OUTFITS = ["local", "street", "local", "ski"] as const;

export class Kokko {
  readonly at = pointAnchor("easter.bonfire");
  readonly reach = { ...this.at, r: PILE_R };
  readonly burn: Burn = { heat: 0, burnt: 0 };
  private readonly next: Burn = { heat: 0, burnt: 0 };
  private fresh = true;
  private unwatched = false;
  today: Happening | null = null;
  here = false;
  private pile: Pile | null = null;
  private smoke: Plumes | null = null;
  private embers: Embers | null = null;
  private gear: WitchGear | null = null;
  private heat: HeatSource | null = null;
  private readonly light = { x: 0, y: NOWHERE_Y, z: 0, color: new THREE.Color("#ff9a48"), intensity: 0, distance: LIGHT.reach, flicker: true };
  private readonly actors = new Actors();
  private readonly events;
  private readonly spots: readonly Place[] = ring(this.at, PEOPLE.high);
  private readonly mouth = new THREE.Vector3();
  private sinkAt: Ctx["batch"]["sinkAt"] = null;
  private lastMinute = -1;
  private lastState: SimState | null = null;
  private start = 0;
  private near = false;
  private waited = 0;
  private hush = 0;
  private sparks = 0;
  private ateOf = "";

  constructor(private readonly ctx: AppContext) {
    this.events = ctx.get("events");
    this.actors.onDrawn = this.wear;
    ctx.npcs.extras.push(this.draw);
  }

  update(dt: number, s: SimState): void {
    const minute = Math.floor(s.time);
    if (minute !== this.lastMinute || s !== this.lastState) {
      if (s !== this.lastState) {
        this.ateOf = "";
        this.fresh = season().holySaturday;
      }
      this.lastMinute = minute;
      this.lastState = s;
      this.today = this.events.rules.active(s.time, "kokko");
      if (season().holySaturday) this.start = startHour(season().sun) * 60;
    }
    const d = s.interior ? Infinity : Math.hypot(s.player.x - this.at.x, s.player.z - this.at.z);
    const away = d > NEAR_M || this.unwatched;
    if (season().holySaturday) this.build();
    else if (this.pile && (d > NEAR_M || (away && this.burn.heat <= EMBERS))) this.clear();
    if (!this.pile) return;
    this.follow(dt, s.time % 1440, away);
    this.glow(dt, d < NEAR_M);
    this.near = !!this.today && d < PEOPLE_NEAR_M;
    if (!this.near) {
      this.here = false;
      this.waited = 0;
    } else if (this.here && d < HEARD_M && onFoot(s)) this.talk(dt);
  }

  /** A burnt heap becomes a new pile only behind the player's back, and once the day has passed no fire is lit. */
  private follow(dt: number, minute: number, away: boolean): void {
    const { burn } = this;
    const next = burnAt(minute, this.start, this.next);
    const renewed = next.burnt < burn.burnt;
    const goesOn = season().holySaturday ? !renewed || away || !!this.today : !renewed && burn.burnt > 0;
    if (this.fresh || goesOn) {
      burn.heat = next.heat;
      burn.burnt = next.burnt;
    } else burn.heat = Math.max(0, burn.heat - (dt * EMBERS) / COOLS_S);
    this.fresh = false;
  }

  private build(): void {
    if (this.pile) return;
    this.fresh = true;
    const { x, z } = this.at;
    const { world, scene } = this.ctx;
    const y = world.heightAt(x, z);
    this.pile = new Pile((dx, dz) => world.heightAt(x + dx, z + dz) - y);
    this.pile.group.position.set(x, y, z);
    this.smoke = new Plumes([x, y + SMOKE_UP_M, z], []);
    this.embers ??= new Embers(scene);
    if (!this.gear) {
      this.gear = new WitchGear();
      scene.add(this.gear.group);
    }
    scene.add(this.pile.group, this.smoke.group);
    setThinSolids(SOLID, [x, z, PILE_R, 0, 0], undefined, [y + 3]);
    if (this.heat) return;
    this.heat = { id: SOLID, kind: "heater", x, z, r: 11, power: 2.2, manual: true };
    registerHeat(this.heat);
    this.light.x = x;
    this.light.z = z;
    world.addLight?.(this.light);
  }

  private glow(dt: number, near: boolean): void {
    const { heat } = this.burn;
    const burns = heat > 0;
    this.pile!.group.visible = near;
    this.pile!.show(this.burn, burns && !!this.today);
    this.heat!.manual = !burns;
    this.light.y = burns ? this.ctx.world.heightAt(this.at.x, this.at.z) + LIGHT.up : NOWHERE_Y;
    this.light.intensity = LIGHT.power * heat;
    const smoke = this.smoke!;
    smoke.group.visible = near && burns;
    const high = this.ctx.renderer.domElement.height;
    if (smoke.group.visible) {
      smoke.group.position.y = (heat - 1) * SMOKE_SINKS_M;
      smoke.setLight(this.ctx.world.sky, this.ctx.gfx.night, heat);
      smoke.update(dt, high);
      this.sparks += dt * SPARKS_PER_S * heat;
      for (; this.sparks >= 1; this.sparks--)
        this.embers!.emit(this.at.x + (Math.random() - 0.5) * 1.6, this.light.y + heat * (Math.random() * 2.5 - 0.5), this.at.z + (Math.random() - 0.5) * 1.6);
    }
    this.embers!.update(dt, high);
  }

  private readonly wear = (key: string, a: Actor, pose: Pose): void => {
    const i = KEYS.indexOf(key);
    if (i >= 0 && i < WITCHES_AT) this.gear?.put(i, a.x, a.y - (this.sinkAt?.(a.x, a.y, a.z) ?? 0), a.z, a.yaw, pose, a.look);
  };

  private readonly draw = (c: Ctx): void => {
    const { gear } = this;
    if (gear) {
      gear.begin();
      gear.glow.value = c.batch.glow.value;
    }
    this.sinkAt = c.batch.sinkAt;
    this.unwatched = !!this.pile && unseen(c, this.at.x, c.world.heightAt(this.at.x, this.at.z), this.at.z, NEAR_M);
    this.actors.begin();
    if (this.near && this.arrived(c)) this.gather(c);
    this.actors.end();
    this.actors.draw(c);
    gear?.end();
  };

  private arrived(c: Ctx): boolean {
    this.waited += c.dt;
    const { x, z } = this.at;
    this.here ||= !!c.fill || this.waited > HIDE_AT_FIRST_S || unseen(c, x, c.world.heightAt(x, z), z, PEOPLE_NEAR_M);
    return this.here;
  }

  private gather(c: Ctx): void {
    const n = WITCHES_AT + PEOPLE[quality.tier];
    for (let i = 0; i < n; i++) {
      const { x, z } = this.spots[i];
      const witch = i < WITCHES_AT;
      const kid = witch || i % 6 === 5;
      const a = this.actors.get(KEYS[i], kid ? "kid" : OUTFITS[i % OUTFITS.length], kid ? "kid" : i % 3 ? "local" : "tourist", DRESS[i]);
      const yaw = Math.atan2(x - this.at.x, z - this.at.z);
      this.actors.set(a, x, c.world.heightAt(x, z), z, yaw, !witch && i % 5 === 1 && this.burn.heat > 0.5 ? "phone" : "idle");
    }
  }

  private talk(dt: number): void {
    this.hush -= dt;
    if (this.hush > 0) return;
    this.hush = TALK_EVERY_S;
    const { heat, burnt } = this.burn;
    const witch = heat > 0 && Math.random() < 0.35;
    const i = witch ? Math.floor(Math.random() * WITCHES_AT) : WITCHES_AT + Math.floor(Math.random() * PEOPLE[quality.tier]);
    const lines = witch ? LINES.witches : heat === 0 ? LINES.wait : burnt > 0.75 ? LINES.sinks : LINES.burns;
    const { x, z } = this.spots[i];
    this.ctx.npcs.bubbles.say(pick(lines), this.mouth.set(x, this.ctx.world.heightAt(x, z) + (witch ? 1.55 : 2), z), {
      who: witch ? "Easter witch" : "Villager",
    });
  }

  canEat(s: SimState): boolean {
    const { today, here, burn, at } = this;
    return !!today && here && burn.heat > 0 && this.ateOf !== today.id && onFoot(s) && Math.hypot(s.player.x - at.x, s.player.z - at.z) < SAUSAGE_REACH_M;
  }

  eat(s: SimState): boolean {
    if (!this.canEat(s)) return false;
    this.ateOf = this.today!.id;
    eatSausage(s);
    cueHand({ kind: "eat", item: "makkara", at: this.at });
    this.ctx.toast(LINES.sausage, "good");
    return true;
  }

  private clear(): void {
    this.pile?.dispose();
    this.smoke?.dispose();
    this.smoke?.group.removeFromParent();
    this.pile = this.smoke = null;
    if (this.embers) this.embers.points.visible = false;
    this.burn.heat = this.burn.burnt = 0;
    this.near = this.here = false;
    this.light.y = NOWHERE_Y;
    this.light.intensity = 0;
    if (this.heat) this.heat.manual = true;
    setThinSolids(SOLID, []);
  }

  dispose(): void {
    this.clear();
    const i = this.ctx.npcs.extras.indexOf(this.draw);
    if (i >= 0) this.ctx.npcs.extras.splice(i, 1);
    this.gear?.dispose();
    this.embers?.points.removeFromParent();
  }
}

export default defineFeature("kokko", {
  after: ["events", "season"],
  mount(ctx) {
    const kokko = new Kokko(ctx);
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing && !f.paused) kokko.update(f.dt, f.state);
    });
    ctx.onDispose(
      registerAction({
        id: "kokko.sausage",
        key: "E",
        priority: PRIORITY.event - 11,
        blocks: true,
        label: (s) => (kokko.canEat(s) ? "Take a sausage from the fire" : null),
        run: (s) => kokko.eat(s),
        at: () => kokko.reach,
      }),
    );
    ctx.onDispose(() => kokko.dispose());
    ctx.debug("kokko", kokko);
    return kokko;
  },
});
