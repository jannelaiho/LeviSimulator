import * as THREE from "three";
import { ease } from "../comfort/timing";
import { defineFeature } from "../features/context";
import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { aimAt, PRIORITY, registerAction } from "../player/actions";
import { propsRegistry } from "../world/props";
import { driveOf } from "../sim/vehicle";
import { notify } from "../ui/notif";
import { wx } from "../weather/runtime";
import type { SimState } from "../sim";
import type { Pose } from "../npc/rig";
import {
  cablesReach,
  carClaimed,
  CELLS,
  clampAt,
  FIRST,
  gaugeCell,
  gaugeText,
  jumpPay,
  MAX_SPARKS,
  GAP,
  GIVE_UP,
  PATIENCE,
  PUSHES,
  REACH,
  STALL_TEMP,
  pickStalled,
  thanks,
  type StallCar,
} from "./rules";
import { pick } from "../math.ts";
import { emoteToBits } from "../player/emotes";
import type { Avatar } from "../player/avatar";
import { standFree } from "../player/workSpot";
import { PUSH_EMOTE, pushPose, pushSpot } from "./pose";

declare module "../features/context" {
  interface Handles {
    frozencar: FrozenCar;
  }
}

const ASK = ['"The car won\'t start. Is that normal?"', '"Do you have cables? Or strong arms? Anything?"'];
const JUMP = ["The engine coughs, thinks about it, and roars.", '"It lives! Here, for the coffee."'];
const PUSH = ['"It started! Hop in… no wait, we\'re fine."', '"Wonderful! You are very strong. Take this."'];
const CLAMPS = ["Red clamp on the dead battery's plus", "Red clamp on your battery's plus", "Black clamp on your battery's minus"];
const ZAP = ['"Careful! Not the battery!"', '"AAH! That was the wrong one!"'];
const BLOWN = '"Okay, stop! We\'ll call a tow truck."';
const PUSH_LABEL = Array.from({ length: PUSHES }, (_, i) => `Push the car (${i}/${PUSHES})`);
const GAUGE = Array.from({ length: CELLS }, (_, i) => `Black clamp on bare engine metal ${gaugeText(i)}`);
const CRANK_S = 2.2;
const LEAN_S = 2.5;
const LEFT_M = 0.4;
const GIVEN_UP = '"We called a tow truck."';

export class FrozenCar {
  car: StallCar | null = null;
  pushes = 0;
  wait = between(FIRST);
  private age = 0;
  private asked = 0;
  private lastPush = -1;
  private clamps = 0;
  private sparks = 0;
  private clock = 0;
  private leanUntil = -1;
  private heavedAt = -1;
  private readonly stand = { x: 0, z: 0 };
  private crankFree = 0;
  private readonly crank = new Repeat(7, 13);
  private readonly done = new Set<number>();
  private readonly v = new THREE.Vector3();
  readonly dispose: () => void;

  constructor(
    private o: {
      cars: () => readonly StallCar[];
      /** a friend drives it, or left it somewhere else */
      away: (id: number) => boolean;
      say: (text: string, at: THREE.Vector3) => void;
      target: (t: { x: number; z: number; label: string; icon: string } | null) => void;
      pay: (eur: number, text: string) => void;
      height: (x: number, z: number) => number;
      free: (s: SimState, x: number, z: number) => boolean;
      move: (x: number, z: number, yaw: number) => void;
    },
  ) {
    const tgt = { x: 0, z: 0, label: "Stalled car", icon: "🚗" };
    this.tgt = tgt;
    this.dispose = registerAction({
      id: "frozencar",
      priority: PRIORITY.vehicle + 20,
      // the stalled car cannot be driven, so its own "hop in" and the cars around it stay out of the way
      blocks: true,
      label: (s) => {
        if (!this.near(s)) return null;
        if (!this.cables(s)) return PUSH_LABEL[Math.min(this.pushes, PUSHES - 1)];
        return this.clamps < CLAMPS.length ? CLAMPS[this.clamps] : GAUGE[gaugeCell(this.clock / ease())];
      },
      run: (s) => this.help(s),
      aim: (s) => (this.car && this.near(s) ? aimAt(s.player.x, s.player.z, s.player.yaw, this.car.x, this.car.z) : 0),
      at: () => (this.car ? { x: this.car.x, y: this.o.height(this.car.x, this.car.z) + 1, z: this.car.z } : null),
    });
  }
  private tgt: { x: number; z: number; label: string; icon: string };

  near(s: SimState): StallCar | null {
    const c = this.car;
    if (!c || s.interior || s.player.mode !== "walk") return null;
    return Math.hypot(c.x - s.player.x, c.z - s.player.z) <= REACH ? c : null;
  }

  cables(s: SimState): boolean {
    const c = this.car;
    if (!c) return false;
    for (const v of driveOf(s).vehicles) {
      if (!v.entered || v.impounded || v.propId === c.id || !(v.kind === "car" || v.kind === "van" || v.kind === "pickup")) continue;
      if (cablesReach(c, v.x, v.z)) return true;
    }
    return false;
  }

  private help(s: SimState): boolean {
    const c = this.near(s);
    if (!c) return false;
    const jump = this.cables(s);
    const now = performance.now();
    if (now - this.lastPush < 250) return true;
    this.lastPush = now;
    if (!jump) {
      this.lean(s, c);
      this.sound("grunt", c, 0.7);
      if (++this.pushes < PUSHES) {
        if (this.clock > this.crankFree) {
          this.crankFree = this.clock + CRANK_S;
          this.sound("crank", c, 0.5, 0.8);
        }
        return true;
      }
    } else if (this.clamps < CLAMPS.length) {
      this.clamps++;
      this.sound("clack", c, 0.5, 1.5);
      return true;
    } else if (!this.clampLast(s, c)) return true;
    const r = Math.random();
    const eur = jump ? jumpPay(r, this.sparks) : thanks(false, r);
    this.o.pay(eur, `The tourist gives you €${eur}.`);
    s.stats.fun += jump ? 3 : 2;
    this.sound("engine", c, 1);
    this.o.say(pick(jump ? JUMP : PUSH), this.at(c, 2.2));
    this.release(c);
    return true;
  }

  private lean(s: SimState, c: StallCar): void {
    const p = s.player;
    this.heavedAt = this.clock;
    if (this.leaning(s)) {
      this.leanUntil = this.clock + LEAN_S;
      return;
    }
    for (const side of [false, true]) {
      const at = pushSpot(c, p.x, p.z, side);
      if (!this.o.free(s, at.x, at.z)) continue;
      this.stand.x = at.x;
      this.stand.z = at.z;
      this.leanUntil = this.clock + LEAN_S;
      this.o.move(at.x, at.z, at.yaw);
      return;
    }
  }

  leaning(s: SimState): boolean {
    const p = s.player;
    return this.clock < this.leanUntil && !s.interior && p.mode === "walk" && Math.hypot(p.x - this.stand.x, p.z - this.stand.z) < LEFT_M;
  }

  pose(t: Pose, s: SimState, time: number, look: Avatar["look"]): number | null {
    return this.leaning(s) ? pushPose(t, time, this.clock - this.heavedAt, look.scale, look.bulk) : null;
  }

  private clampLast(s: SimState, c: StallCar): boolean {
    const hit = clampAt(gaugeCell(this.clock / ease()));
    if (hit === "bolt") return true;
    if (hit === "slip") {
      this.sound("scrape", c, 0.4, 1.3);
      return false;
    }
    this.sparks++;
    this.sound("zap", c, 1);
    s.stats.fun = Math.max(0, s.stats.fun - 1);
    if (this.sparks >= MAX_SPARKS) {
      this.o.say(BLOWN, this.at(c, 2.2));
      this.release(c);
    } else this.o.say(pick(ZAP), this.at(c, 2.2));
    return false;
  }

  private sound(name: string, c: StallCar, gain: number, pitch = 1): void {
    audio.playOutdoors(name, c.x, this.o.height(c.x, c.z) + 0.8, c.z, { gain, pitch });
  }

  private at(c: StallCar, h: number): THREE.Vector3 {
    return this.v.set(c.x, this.o.height(c.x, c.z) + h, c.z);
  }

  private taken(s: SimState, c: StallCar): boolean {
    const d = driveOf(s);
    for (const v of d.vehicles) if (v.propId === c.id) return carClaimed(true, true, !!v.entered, Math.hypot(v.x - c.x, v.z - c.z));
    return carClaimed(d.taken.includes(c.id) || this.o.away(c.id), false, false, 0);
  }

  private release(c: StallCar): void {
    this.done.add(c.id);
    this.car = null;
    this.pushes = 0;
    this.clamps = 0;
    this.sparks = 0;
    this.wait = between(GAP);
    this.o.target(null);
  }

  force(s: SimState): boolean {
    return this.start(s, Math.random());
  }

  private start(s: SimState, r: number): boolean {
    const skip = new Set(this.done);
    for (const id of driveOf(s).taken) skip.add(id);
    const c = pickStalled(this.o.cars(), s.player.x, s.player.z, r, skip);
    if (!c) return false;
    this.car = c;
    this.pushes = 0;
    this.clamps = 0;
    this.sparks = 0;
    this.age = 0;
    this.asked = 0;
    this.tgt.x = c.x;
    this.tgt.z = c.z;
    this.o.target(this.tgt);
    notify({
      app: "maps",
      key: "frozencar",
      text: "A tourist's car won't start in the cold",
      alert: { title: "Car won't start at −30", x: c.x, z: c.z, still: () => this.car === c },
    });
    return true;
  }

  update(dt: number, s: SimState, paused: boolean): void {
    if (paused) return;
    this.clock += dt;
    const c = this.car;
    if (c) {
      if (this.clamps && !this.cables(s)) this.clamps = 0;
      this.age += dt;
      this.asked -= dt;
      if (!this.clamps && this.crank.tick(dt)) this.sound("crank", c, 0.7);
      const d = Math.hypot(c.x - s.player.x, c.z - s.player.z);
      const out = this.taken(s, c);
      // indoors the player's coordinates belong to another scene, so only the patience runs out there
      if ((d > GIVE_UP && !s.interior) || this.age > PATIENCE || out) {
        if (d < 60 && !out && !s.interior) this.o.say(GIVEN_UP, this.at(c, 2.2));
        this.release(c);
      } else if (d < 14 && this.asked <= 0 && !s.interior) {
        this.asked = 25;
        this.o.say(pick(ASK), this.at(c, 2.2));
      }
      return;
    }
    const p = s.player;
    if (s.interior || s.blackout || p.mode !== "walk" || wx.tempC > STALL_TEMP) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = this.start(s, Math.random()) ? between(GAP) : 8;
  }
}

function between([a, b]: [number, number]): number {
  return a + Math.random() * (b - a);
}

export default defineFeature("frozencar", {
  after: ["events", "encounters", "net", "wheels"],
  mount(ctx) {
    const events = ctx.get("events");
    const npcs = ctx.npcs;
    const fc = new FrozenCar({
      cars: () => {
        const props = propsRegistry.current;
        return props ? props.takeables().filter((t) => !props.takeableHidden(t.id)) : [];
      },
      away: (id) => ctx.drive.netTaken.has(id) || ctx.drive.heardAway.has(id),
      say: (text, at) => npcs.bubbles.say(text, at, { who: "Tourist" }),
      target: (t) => (events.carTarget = t),
      pay: (eur, text) => ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } }),
      height: (x, z) => ctx.world.heightAt(x, z),
      free: (s, x, z) => standFree((at, r) => ctx.world.collide(at, r), s, x, ctx.world.heightAt(x, z), z),
      move: (x, z, yaw) => ctx.push({ type: "teleport", x, z, yaw }),
    });
    const { avatar } = ctx;
    const prevEmote = avatar.emote;
    avatar.emote = (t, mode, time) => prevEmote?.(t, mode, time) ?? (avatar.armsUsed ? null : fc.pose(t, ctx.state(), time, avatar.look));
    const net = ctx.get("net");
    const prevBits = net.emoteBits;
    net.emoteBits = () => prevBits?.() || (fc.leaning(ctx.state()) && !avatar.armsUsed ? emoteToBits(PUSH_EMOTE) : 0);
    ctx.onFrame("player", (f) => fc.update(f.dt, f.state, f.paused || !f.playing));
    ctx.debug("frozencar", fc);
    ctx.onDispose(fc.dispose);
    return fc;
  },
});
