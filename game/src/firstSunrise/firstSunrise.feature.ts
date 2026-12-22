import * as THREE from "three";
import { disposeModel, makeVehicleModel, type VehicleModel } from "../drive/models";
import { type Act, Actors } from "../events/actors";
import { doneEncounters } from "../events/done";
import { type Happening, seedDay } from "../events/schedule";
import { type AppContext, defineFeature } from "../features/context";
import { cueHand } from "../hands/cue";
import { SEAT_AHEAD_M, SEAT_Y } from "../lastParcels/joulupukki";
import type { Ctx } from "../npc/common";
import { FEAT, type Look } from "../npc/rig";
import { place } from "../place";
import { pointAnchor } from "../place/anchors";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { SUN_DISC } from "../render/atmosphere";
import { quality } from "../render/quality";
import { season } from "../season";
import { sunEdge, sunRises, sunSets } from "../season/firstSunrise";
import { sunAltAz, type SunPos } from "../season/solar";
import { deed } from "../sim/deeds";
import { TIME_SCALE } from "../sim/timeScale";
import type { SimState } from "../sim/types";
import { CoffeeFire } from "./fire";
import { type Climber, climbers, COFFEE_REACH_M, drinkCoffee, LINES, newStep, SEEN_AFTER_S, SEEN_WITHIN_M, viewSpots, WALK, whereIs } from "./rules";

declare module "../sim/deeds" {
  interface Deeds {
    sunrise: true;
  }
}

declare module "../features/context" {
  interface Handles {
    firstSunrise: FirstSunrise;
  }
}

const PEOPLE = { low: 11, medium: 17, high: 17 } as const;
const HOST = 0;
const NORTH = 1;
const PHOTO_EVERY = 4;
const NEAR_M = 260;
const TALK_M = 30;
const TALK_EVERY_S = 7;
const CHEER_S = 14;
const SLED_AHEAD_M = 0.75;
const SUN_IN_PHOTO = 0.25;
const NAMES = ["Villager", "Tourist", "Skier"] as const;
const OUTFITS = ["local", "street", "ski"] as const;
const _free = new THREE.Vector3();
const _sun: SunPos = { alt: 0, az: 0 };

function dressHost(l: Look): void {
  l.jacket = new THREE.Color("#5d6b4a");
  l.pants = new THREE.Color("#2f2b27");
  l.hatType = 0;
  l.hat = new THREE.Color("#c4622d");
  l.feat = ((l.feat ?? 0) | FEAT.MITTEN | FEAT.HAIR | FEAT.POCKETS) & ~(FEAT.BACKPACK | FEAT.GOGGLES_UP);
}

function dressPensioner(l: Look): void {
  l.jacket = new THREE.Color("#7a5a8c");
  l.pants = new THREE.Color("#33363d");
  l.hatType = 2;
  l.hat = new THREE.Color("#8d8578");
  l.hair = new THREE.Color("#d6d4d0");
  l.scale = 0.92;
  l.feat = ((l.feat ?? 0) | FEAT.HAIR | FEAT.MITTEN | FEAT.GLASS) & ~FEAT.BACKPACK;
}

const pickLine = (lines: readonly string[]): string => lines[Math.floor(Math.random() * lines.length)];

export class FirstSunrise {
  today: Happening | null = null;
  readonly fireAt = { x: 0, z: 0 };
  private crowd: Climber[] = [];
  private readonly step = newStep();
  private readonly actors = new Actors();
  private readonly events;
  private readonly at = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private fire: CoffeeFire | null = null;
  private sled: VehicleModel | null = null;
  private lastMinute = -1;
  private laidFor = "";
  private hush = 0;
  private wasUp = false;
  private seenFor = 0;
  private cupOf = "";
  private keys: string[] = [];
  private lastState: SimState | null = null;
  private clock = 0;

  constructor(private readonly ctx: AppContext) {
    this.events = ctx.get("events");
    ctx.npcs.extras.push(this.actors.draw as (c: Ctx) => void);
  }

  update(dt: number, s: SimState): void {
    this.clock += dt;
    const minute = Math.floor(s.time);
    if (minute !== this.lastMinute || s !== this.lastState) {
      if (s !== this.lastState) this.cupOf = "";
      this.lastState = s;
      this.lastMinute = minute;
      this.today = this.events.rules.active(s.time, "sunrise");
      if (this.today) {
        if (s.sunSeen === season().dateKey) doneEncounters.add(this.today.id);
        else doneEncounters.delete(this.today.id);
        this.lay(this.today);
      }
    }
    const h = this.today;
    this.actors.begin();
    if (h) this.gather(dt, s, h);
    else this.pack();
    this.actors.end();
  }

  private gather(dt: number, s: SimState, h: Happening): void {
    const now = s.time % 1440;
    const p = s.player;
    const view = Math.hypot(p.x - h.x, p.z - h.z);
    const near = !s.interior && view < NEAR_M;
    this.showFire(near && whereIs(this.crowd[HOST], now, this.step).walk === WALK.there);
    this.watch(dt, s, h, view);
    if (!near) {
      if (this.sled) this.sled.root.visible = false;
      return;
    }
    const sun = season().sun;
    const sinceEdge = now - sunRises(sun) * 60;
    const up = sunEdge(now / 60, sun.noon, sun.half) > 0;
    for (let i = 0; i < this.crowd.length; i++) this.place(i, now, sinceEdge, up);
    this.talk(dt, s, now, sinceEdge, up, view);
  }

  private lay(h: Happening): void {
    const key = `${season().dateKey}:${seedDay(h)}`;
    if (this.laidFor === key) return;
    this.laidFor = key;
    const W = this.ctx.world;
    const spots = viewSpots(h, PEOPLE.high, (x, z) => !W.collide(_free.set(x, W.heightAt(x, z), z), 0.6));
    const way = [pointAnchor("sunrise.door"), pointAnchor("sunrise.path"), pointAnchor("sunrise.turn")];
    const sun = season().sun;
    this.crowd = climbers(spots, way, sunRises(sun) * 60, sunSets(sun) * 60).slice(0, PEOPLE[quality.tier]);
    this.keys = this.crowd.map((_, i) => `sunrise:${i}`);
    this.fireAt.x = this.crowd[HOST].x - 1.1;
    this.fireAt.z = this.crowd[HOST].z + 0.2;
  }

  private place(i: number, now: number, sinceEdge: number, up: boolean): void {
    const at = whereIs(this.crowd[i], now, this.step);
    const key = this.keys[i];
    if (at.walk === WALK.absent) {
      this.actors.remove(key);
      if (i === NORTH && this.sled) this.sled.root.visible = false;
      return;
    }
    const y = this.ctx.world.heightAt(at.x, at.z);
    const kid = i > NORTH && i % 7 === 5;
    const a = this.actors.get(key, kid ? "kid" : i <= NORTH ? "local" : OUTFITS[i % 3], i % 3 === 0 || i <= NORTH ? "local" : "tourist", this.dress(i));
    if (i === NORTH) {
      this.placeNorth(at.walk === WALK.there, y);
      if (at.walk === WALK.there) this.actors.set(a, at.x, y + SEAT_Y, at.z + SEAT_AHEAD_M, 0, "sit");
      else this.actors.set(a, at.x, y, at.z, at.yaw, "walk", 1.25);
      return;
    }
    if (at.walk !== WALK.there) this.actors.set(a, at.x, y, at.z, at.yaw, "walk", 1.25);
    else this.actors.set(a, at.x, y, at.z, i === HOST && !up ? Math.PI / 2 : Math.PI + Math.sin(i * 4.7) * 0.25, this.act(i, sinceEdge, up));
  }

  private dress(i: number): ((l: Look) => void) | undefined {
    return i === HOST ? dressHost : i === NORTH ? dressPensioner : undefined;
  }

  private act(i: number, sinceEdge: number, up: boolean): Act {
    if (!up || i === HOST) return "idle";
    if (i % PHOTO_EVERY === 2) return "phone";
    return i % 3 !== 0 && sinceEdge / TIME_SCALE < CHEER_S ? "cheer" : "idle";
  }

  private placeNorth(seated: boolean, y: number): void {
    if (!this.sled) {
      this.sled = makeVehicleModel("kicksled", "#6b4a34");
      this.ctx.scene.add(this.sled.root);
    }
    const { root } = this.sled;
    const { x, z, yaw } = this.step;
    root.visible = true;
    if (seated) {
      root.position.set(x, y, z);
      root.rotation.y = 0;
      return;
    }
    const sx = x - Math.sin(yaw) * SLED_AHEAD_M;
    const sz = z - Math.cos(yaw) * SLED_AHEAD_M;
    root.position.set(sx, this.ctx.world.heightAt(sx, sz), sz);
    root.rotation.y = yaw;
  }

  private showFire(on: boolean): void {
    if (on && !this.fire) {
      this.fire = new CoffeeFire();
      this.fire.group.position.set(this.fireAt.x, this.ctx.world.heightAt(this.fireAt.x, this.fireAt.z), this.fireAt.z);
      this.ctx.scene.add(this.fire.group);
    }
    if (!this.fire) return;
    this.fire.group.visible = on;
    if (on) this.fire.flicker(this.clock);
  }

  private talk(dt: number, s: SimState, now: number, sinceEdge: number, up: boolean, view: number): void {
    this.hush -= dt;
    if (up && !this.wasUp) this.hush = 0;
    this.wasUp = up;
    if (this.hush > 0 || view > TALK_M || !onFoot(s)) return;
    const i = Math.floor(Math.random() * this.crowd.length);
    if (i === NORTH && up) return;
    this.hush = TALK_EVERY_S;
    if (whereIs(this.crowd[i], now, this.step).walk !== WALK.there) return;
    const after = !up && sinceEdge > 0;
    if (i === NORTH) return this.say(after ? LINES.northAfter : LINES.northWait, "Pensioner on a kick sled");
    const lines = after ? LINES.gone : !up ? LINES.wait : sinceEdge / TIME_SCALE < CHEER_S ? LINES.edge : LINES.up;
    this.say(pickLine(lines), i === HOST ? "The one with the coffee" : NAMES[i % 3]);
  }

  private say(text: string, who: string): void {
    const { x, z } = this.step;
    this.ctx.npcs.bubbles.say(text, this.at.set(x, this.ctx.world.heightAt(x, z) + 2, z), { who });
  }

  private watch(dt: number, s: SimState, h: Happening, view: number): void {
    if (doneEncounters.has(h.id) || s.interior || view > SEEN_WITHIN_M || SUN_DISC.amount < SUN_IN_PHOTO) return;
    this.seenFor += dt;
    if (this.seenFor < SEEN_AFTER_S) return;
    this.seenFor = 0;
    doneEncounters.add(h.id);
    const { dateKey } = season();
    if (s.sunSeen === dateKey) return;
    s.sunSeen = dateKey;
    s.sunExcuse = true;
    s.stats.fun += 5;
    deed(s, "sunrise");
    this.ctx.toast(LINES.excuse, "good");
  }

  canDrink(s: SimState): boolean {
    return (
      !!this.today &&
      this.cupOf !== this.today.id &&
      !!this.fire?.group.visible &&
      onFoot(s) &&
      Math.hypot(s.player.x - this.fireAt.x, s.player.z - this.fireAt.z) < COFFEE_REACH_M
    );
  }

  drink(s: SimState): boolean {
    if (!this.canDrink(s)) return false;
    this.cupOf = this.today!.id;
    drinkCoffee(s);
    cueHand({ kind: "drink", item: "coffee", at: this.fireAt });
    this.ctx.toast(LINES.coffee, "good");
    return true;
  }

  sunInPicture(): boolean {
    if (!this.today || SUN_DISC.amount < SUN_IN_PHOTO) return false;
    const { sun } = season();
    sunAltAz(place.latitude, sun.maxElev, (this.lastMinute % 1440) / 60 - sun.noon, _sun);
    const cam = this.ctx.camera;
    cam.updateMatrixWorld();
    this.ahead.set(-Math.sin(_sun.az), 0, Math.cos(_sun.az)).multiplyScalar(1000).add(cam.position).project(cam);
    return this.ahead.z < 1 && Math.abs(this.ahead.x) < 1 && Math.abs(this.ahead.y) < 1;
  }

  private pack(): void {
    if (this.fire) {
      this.ctx.scene.remove(this.fire.group);
      this.fire.dispose();
      this.fire = null;
    }
    if (this.sled) {
      this.ctx.scene.remove(this.sled.root);
      disposeModel(this.sled);
      this.sled = null;
    }
  }

  dispose(): void {
    this.pack();
  }
}

export default defineFeature("firstSunrise", {
  after: ["events", "season", "phone", "photogoals"],
  mount(ctx) {
    const sunrise = new FirstSunrise(ctx);
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.paused && f.playing) sunrise.update(f.dt, f.state);
    });
    const phone = ctx.get("phone");
    const before = phone.momentsInFrame;
    phone.momentsInFrame = () => {
      const moments = before?.() ?? [];
      return !ctx.state().interior && sunrise.sunInPicture() ? [...moments, "sunrise"] : moments;
    };
    ctx.onDispose(() => {
      phone.momentsInFrame = before;
    });
    ctx.onDispose(
      registerAction({
        id: "sunrise.coffee",
        key: "E",
        priority: PRIORITY.event - 10,
        blocks: true,
        label: (s) => (sunrise.canDrink(s) ? "Have a coffee from the fire" : null),
        run: (s) => sunrise.drink(s),
        at: () => (sunrise.today ? sunrise.fireAt : null),
      }),
    );
    ctx.debug("firstSunrise", sunrise);
    ctx.onDispose(() => sunrise.dispose());
    return sunrise;
  },
});
