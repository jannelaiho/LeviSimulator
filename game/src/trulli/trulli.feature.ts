import * as THREE from "three";
import { type Actor, Actors } from "../events/actors";
import { doneEncounters } from "../events/done";
import type { Happening } from "../events/schedule";
import { type AppContext, defineFeature } from "../features/context";
import { cueHand } from "../hands/cue";
import { type Ctx, unseen } from "../npc/common";
import { FEAT, type Look, type Pose } from "../npc/rig";
import { type Leftover, takeLeftover } from "../nuutti/rules";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { season } from "../season";
import type { SimState } from "../sim/types";
import { WitchGear } from "./gear";
import { dealFor, FEE, HEARD_M, labelFor, LINES, REACH_M, RHYME, RHYME_GAP_S, type Spot, standing, TALK_EVERY_S, treatOf, WITCHES } from "./rules";

declare module "../features/context" {
  interface Handles {
    trulli: Trulli;
  }
}

const NEAR_M = 160;
const HIDE_AT_FIRST_S = 20;
const PARENT = "trulli:parent";
const PARENT_BEHIND_M = 5;
const TURN_RATE = 5;
const KEYS = Array.from({ length: WITCHES }, (_, i) => `trulli:${i}`);
const SIZES = [0.7, 0.62, 0.74, 0.58];

const dress = (i: number) => (l: Look) => {
  l.hatType = 0;
  l.hatless = true;
  l.scale = SIZES[i];
  l.feat = ((l.feat ?? 0) | FEAT.HAIR | FEAT.MITTEN | FEAT.SMILE) & ~(FEAT.BACKPACK | FEAT.GOGGLES_UP | FEAT.FUR_TRIM);
};
const DRESS = KEYS.map((_, i) => dress(i));

const pick = (lines: readonly string[]): string => lines[Math.floor(Math.random() * lines.length)];
const angDiff = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Trulli {
  today: Happening | null = null;
  readonly spots: Spot[] = [];
  readonly gear = new WitchGear();
  private readonly actors = new Actors();
  private readonly events;
  private readonly food: Leftover = { name: "", hand: null, pocket: -1 };
  private readonly at = new THREE.Vector3();
  /** how deep a figure stands in the snow; what it wears goes down with it */
  private sinkAt: Ctx["batch"]["sinkAt"] = null;
  private facing = 0;
  private laidFor = "";
  private lastMinute = -1;
  private lastState: SimState | null = null;
  private near = false;
  here = false;
  private waited = 0;
  private line = 0;
  private hush = 0;

  constructor(private readonly ctx: AppContext) {
    this.events = ctx.get("events");
    ctx.scene.add(this.gear.group);
    this.actors.onDrawn = this.wear;
    ctx.npcs.extras.push(this.draw);
  }

  private readonly wear = (key: string, a: Actor, pose: Pose): void => {
    const i = KEYS.indexOf(key);
    if (i >= 0) this.gear.put(i, a.x, a.y - (this.sinkAt?.(a.x, a.y, a.z) ?? 0), a.z, a.yaw, pose, a.look);
  };

  private readonly draw = (c: Ctx): void => {
    this.gear.begin();
    this.gear.glow.value = c.batch.glow.value;
    this.sinkAt = c.batch.sinkAt;
    this.actors.begin();
    if (this.today && this.near && this.arrived(c, this.today)) this.stand(c);
    this.actors.end();
    this.actors.draw(c);
    this.gear.end();
  };

  private arrived(c: Ctx, h: Happening): boolean {
    this.waited += c.dt;
    this.here ||= !!c.fill || this.waited > HIDE_AT_FIRST_S || unseen(c, h.x, c.world.heightAt(h.x, h.z), h.z, NEAR_M);
    return this.here;
  }

  private stand(c: Ctx): void {
    const p = this.ctx.state().player;
    for (let i = 0; i < WITCHES; i++) {
      const { x, z } = this.spots[i];
      const fresh = !this.actors.placed(KEYS[i]);
      const a = this.actors.get(KEYS[i], "kid", "kid", DRESS[i]);
      const close = Math.hypot(p.x - x, p.z - z) < HEARD_M;
      const want = close ? Math.atan2(x - p.x, z - p.z) : this.facing + (i - 1.5) * 0.12;
      const yaw = fresh ? want : a.yaw + angDiff(a.yaw, want) * Math.min(1, c.dt * TURN_RATE);
      this.actors.set(a, x, c.world.heightAt(x, z), z, yaw, close && this.line > 0 && this.line <= WITCHES && this.line - 1 === i ? "wave" : "idle");
    }
    const h = this.today!;
    const x = h.x + Math.sin(this.facing) * PARENT_BEHIND_M;
    const z = h.z + Math.cos(this.facing) * PARENT_BEHIND_M;
    this.actors.set(this.actors.get(PARENT, "street", "tourist"), x, c.world.heightAt(x, z), z, this.facing + 0.6, "phone");
  }

  update(dt: number, s: SimState): void {
    const minute = Math.floor(s.time);
    if (minute !== this.lastMinute || s !== this.lastState) {
      this.lastMinute = minute;
      this.lastState = s;
      this.today = this.events.rules.active(s.time, "trulli");
      if (this.today) this.lay(this.today, s);
    }
    const h = this.today;
    const d = h && !s.interior ? Math.hypot(s.player.x - h.x, s.player.z - h.z) : Infinity;
    this.near = d < NEAR_M;
    if (!this.near) {
      this.here = false;
      this.waited = 0;
    }
    if (this.here && d < HEARD_M && onFoot(s)) this.speak(dt, s);
  }

  private lay(h: Happening, s: SimState): void {
    if (this.blessed(s)) doneEncounters.add(h.id);
    else doneEncounters.delete(h.id);
    if (this.laidFor === h.id) return;
    this.laidFor = h.id;
    this.line = 0;
    this.hush = 0;
    const [sx, sz] = this.events.places.square;
    this.facing = Math.atan2(h.x - sx, h.z - sz);
    this.spots.splice(0, this.spots.length, ...standing(h, this.facing));
  }

  private speak(dt: number, s: SimState): void {
    this.hush -= dt;
    if (this.hush > 0) return;
    if (this.line < WITCHES) {
      this.say(this.line, RHYME[this.line++]);
      this.hush = this.line < WITCHES ? RHYME_GAP_S : TALK_EVERY_S;
      return;
    }
    this.line = WITCHES + 1;
    this.hush = TALK_EVERY_S;
    this.say(Math.floor(Math.random() * WITCHES), pick(this.blessed(s) ? LINES.after : LINES.wait));
  }

  private say(i: number, text: string): void {
    const { x, z } = this.spots[i];
    this.ctx.npcs.bubbles.say(text, this.at.set(x, this.ctx.world.heightAt(x, z) + 1.55, z), { who: "Easter witch" });
  }

  blessed(s: SimState): boolean {
    return s.twig === season().dateKey;
  }

  nearest(s: SimState): Spot | null {
    if (!this.today || !this.here || !onFoot(s)) return null;
    let best: Spot | null = null;
    let bd = REACH_M;
    for (const p of this.spots) {
      const d = Math.hypot(p.x - s.player.x, p.z - s.player.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  label(s: SimState): string | null {
    if (this.blessed(s) || !this.nearest(s)) return null;
    return labelFor(dealFor(s.stats.money, treatOf(s, this.food)), this.food);
  }

  deal(s: SimState): boolean {
    const at = this.nearest(s);
    if (!at || this.blessed(s)) return false;
    const deal = dealFor(s.stats.money, treatOf(s, this.food));
    if (deal === "food") {
      const { name, hand } = this.food;
      takeLeftover(s, this.food);
      cueHand({ kind: "give", item: hand ?? "sausage", at, pocket: !hand });
      this.ctx.toast(LINES.food(name), "good");
    } else if (deal === "money") {
      this.ctx.push({ type: "crime", cmd: { a: "pay", amount: FEE, text: "" } });
      this.ctx.toast(LINES.money, "good");
    } else this.ctx.toast(LINES.credit, "info");
    s.stats.fun = Math.min(100, s.stats.fun + (deal === "credit" ? 3 : 8));
    s.twig = season().dateKey;
    doneEncounters.add(this.today!.id);
    this.line = WITCHES + 1;
    this.hush = 2;
    return true;
  }

  dispose(): void {
    const i = this.ctx.npcs.extras.indexOf(this.draw);
    if (i >= 0) this.ctx.npcs.extras.splice(i, 1);
    this.gear.dispose();
  }
}

export default defineFeature("trulli", {
  after: ["events", "season"],
  mount(ctx) {
    const trulli = new Trulli(ctx);
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing && !f.paused) trulli.update(f.dt, f.state);
    });
    ctx.onDispose(
      registerAction({
        id: "trulli.deal",
        key: "E",
        priority: PRIORITY.event - 12,
        label: (s) => trulli.label(s),
        run: (s) => trulli.deal(s),
        at: (s) => trulli.nearest(s),
      }),
    );
    ctx.onDispose(() => trulli.dispose());
    ctx.debug("trulli", trulli);
    return trulli;
  },
});
