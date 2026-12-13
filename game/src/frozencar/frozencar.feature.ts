/**
 * The frozen car: on a very cold day a tourist's parked car (one of the village's parked prop cars, so always on a road
 * or a parking spot) will not start. A headline alert, the map and a beacon point to it and a tourist asks for help in
 * a speech bubble. E next to it jump-starts it with the cables from the glovebox of a car of the player's own standing
 * close by, otherwise each tap pushes (rules.ts). The thank-you is a few euros and some fun. Local to this client.
 * Debug: window.__levi.frozencar (force() stalls the nearest suitable car now, ignoring the weather).
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { aimAt, PRIORITY, registerAction } from "../player/actions";
import { propsRegistry } from "../world/props";
import { driveOf } from "../sim/vehicle";
import { notify } from "../ui/notif";
import { wx } from "../weather/runtime";
import type { SimState } from "../sim";
import { cablesReach, FIRST, GAP, GIVE_UP, PATIENCE, PUSHES, REACH, STALL_TEMP, pickStalled, thanks, type StallCar } from "./rules";

declare module "../features/context" {
  interface Handles {
    frozencar: FrozenCar;
  }
}

/** metres a shoved stalled car may move before it counts as taken */
const MOVED = 3;
const ASK = ["\"Excuse me! The car won't start. It's minus thirty. Is that normal?\"", '"Hello? Do you have cables? Or strong arms? Anything?"'];
const JUMP = [
  'The engine coughs, thinks about it, and roars. "Kiitos! You saved our whole holiday."',
  '"It lives! Thank you, thank you. Here, for the coffee."',
];
const PUSH = [
  '"It started! Hop in… no wait, we\'re fine. Thank you! Here."',
  'The engine catches on the last shove. "Wonderful! You are very strong. Take this."',
];
const CABLES = "Cables from your glovebox. The red one goes on the plus. Everyone is very serious about this.";
const PUSH_LABEL = Array.from({ length: PUSHES }, (_, i) => `Push the car (${i}/${PUSHES})`);
const GIVEN_UP = '"We called a tow truck. Thanks anyway!"';

export class FrozenCar {
  car: StallCar | null = null;
  pushes = 0;
  /** seconds of eligible time left before the next stall */
  wait = between(FIRST);
  private age = 0;
  private asked = 0;
  private lastPush = -1;
  private readonly done = new Set<number>();
  private readonly v = new THREE.Vector3();
  readonly dispose: () => void;

  constructor(
    private o: {
      cars: () => readonly StallCar[];
      say: (text: string, at: THREE.Vector3) => void;
      target: (t: { x: number; z: number; label: string; icon: string } | null) => void;
      toast: (t: string) => void;
      height: (x: number, z: number) => number;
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
        return this.cables(s) ? "Jump-start the car with your cables" : PUSH_LABEL[Math.min(this.pushes, PUSHES - 1)];
      },
      run: (s) => this.help(s),
      aim: (s) => (this.car && this.near(s) ? aimAt(s.player.x, s.player.z, s.player.yaw, this.car.x, this.car.z) : 0),
      at: () => (this.car ? { x: this.car.x, y: this.o.height(this.car.x, this.car.z) + 1, z: this.car.z } : null),
    });
  }
  private tgt: { x: number; z: number; label: string; icon: string };

  /** The stalled car, if the player stands at it on foot. */
  near(s: SimState): StallCar | null {
    const c = this.car;
    if (!c || s.interior || s.player.mode !== "walk") return null;
    return Math.hypot(c.x - s.player.x, c.z - s.player.z) <= REACH ? c : null;
  }

  /** A car of the player's own, close enough to the stalled one for the cables. */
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
    if (!jump) {
      // a quick push is a push each press, not a held key
      const now = performance.now();
      if (now - this.lastPush < 250) return true;
      this.lastPush = now;
      if (++this.pushes < PUSHES) return true;
    } else this.o.toast(CABLES);
    const r = Math.random();
    s.stats.money += thanks(jump, r);
    s.stats.fun += jump ? 4 : 3;
    this.o.say(pickOne(jump ? JUMP : PUSH), this.at(c, 2.2));
    this.release(c);
    return true;
  }

  private at(c: StallCar, h: number): THREE.Vector3 {
    return this.v.set(c.x, this.o.height(c.x, c.z) + h, c.z);
  }

  /**
   * Whether somebody has made the car their own: driven it, taken it away or shoved it off its spot. A car merely
   * woken into a vehicle by the player's own car driving up for the cables is still the stalled one.
   */
  private taken(s: SimState, c: StallCar): boolean {
    const d = driveOf(s);
    if (d.taken.includes(c.id)) return true;
    for (const v of d.vehicles) if (v.propId === c.id && (v.entered || Math.hypot(v.x - c.x, v.z - c.z) > MOVED)) return true;
    return false;
  }

  private release(c: StallCar): void {
    this.done.add(c.id);
    this.car = null;
    this.pushes = 0;
    this.wait = between(GAP);
    this.o.target(null);
  }

  /** Stall the nearest suitable car now (debug, tests: ignores the weather). */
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
    this.age = 0;
    this.asked = 0;
    this.tgt.x = c.x;
    this.tgt.z = c.z;
    this.o.target(this.tgt);
    notify({
      app: "maps",
      key: "frozencar",
      text: "A tourist's car won't start in the cold",
      alert: { title: "Car won't start at −30", x: c.x, z: c.z },
    });
    return true;
  }

  update(dt: number, s: SimState, paused: boolean): void {
    if (paused) return;
    const c = this.car;
    if (c) {
      this.age += dt;
      this.asked -= dt;
      const d = Math.hypot(c.x - s.player.x, c.z - s.player.z);
      const out = this.taken(s, c);
      // indoors the player's coordinates belong to another scene, so only the patience runs out there
      if ((d > GIVE_UP && !s.interior) || this.age > PATIENCE || out) {
        if (d < 60 && !out && !s.interior) this.o.say(GIVEN_UP, this.at(c, 2.2));
        this.release(c);
      } else if (d < 14 && this.asked <= 0 && !s.interior) {
        this.asked = 25;
        this.o.say(pickOne(ASK), this.at(c, 2.2));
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

function pickOne(a: string[]): string {
  return a[Math.floor(Math.random() * a.length)];
}

export default defineFeature("frozencar", {
  after: ["events", "encounters"],
  mount(ctx) {
    const events = ctx.get("events");
    const npcs = ctx.npcs;
    const fc = new FrozenCar({
      cars: () => propsRegistry.current?.takeables() ?? [],
      say: (text, at) => npcs.bubbles.say(text, at, { who: "Tourist" }),
      target: (t) => (events.carTarget = t),
      toast: (t) => ctx.toast(t, "info"),
      height: (x, z) => ctx.world.heightAt(x, z),
    });
    ctx.onFrame("player", (f) => fc.update(f.dt, f.state, f.paused || !f.playing));
    ctx.debug("frozencar", fc);
    ctx.onDispose(fc.dispose);
    return fc;
  },
});
