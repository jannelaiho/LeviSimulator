/**
 * Dropped things on the ground: what this player sees and picks up, and the talk with the room about them.
 *
 *  - Dropping: G on the equipment wheel (a long touch on a fan slot) pushes a "drops" command; the sim moves the
 *    thing into its outbox, and this glue drains the outbox in the same frame to the room (it announced FX_DROPS),
 *    which puts it down and tells everyone. Offline, or in a room without FX_DROPS, nothing can be dropped. The
 *    trip is saved straight after, so reloading cannot bring the thing back into the inventory as a copy.
 *  - Picking up: E (a minor pick-up: it never takes E from a door, a car or a person). Online the room decides who
 *    gets it; only the winner's sim adds it. A thing that no longer fits stays at the winner's feet.
 *  - A drop on its way when the line goes waits until the next welcome. The room says what it can vouch for about
 *    this page's drops (Welcome.dv): one that the room it was sent to vouches it handled and never took comes back
 *    into the inventory; anything else is the room's or lost, never a copy.
 *  - Lifetime: past DROP_LIFE_MS a thing is cleared away once nobody here can see it (unseen()); the room forgets it
 *    later. A thing the room clears away (its cap, its time) is likewise only taken off the screen out of sight.
 * It deliberately has no HUD of its own: every line goes on the prompt line.
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { Welcome } from "../net/protocol";
import { FX_DROPS } from "../net/protocol";
import type { Net } from "../net";
import { PRIORITY, registerAction } from "../player/actions";
import type { WheelDrop } from "../player/wheels";
import { CODE_SKIS, DROP_LIFE_MS, DROP_TAG, OP_DROP, OP_GONE, OP_GRAB, OP_NOGRAB, OP_REFUSED, validWireDrop } from "./proto";
import { canTake, dropKind, dropSource, dropsOf, thingName, type DropKind, type DropThing } from "./sim";
import { unseen } from "../npc/sight";
import { dropModel } from "./models";

export interface DropOptions {
  scene: THREE.Scene;
  camera: THREE.Camera;
  world: { heightAt(x: number, z: number): number; normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 };
  net: Net;
  commands: Command[];
  getState: () => SimState;
  save: () => void;
  /** the low graphics tier: no snow patch, a shorter range and a few things drawn at most */
  low?: () => boolean;
}

/** draw things within this range (m) */
const VIEW_R = 70;
/** on low graphics: the range (m) and the most things drawn at once (the nearest) */
const VIEW_R_LOW = 35;
const MAX_DRAWN_LOW = 8;
const REACH = 1.8;
const REACH_Y = 1.7;
const GONE_FAR = 45;
/** seconds between visibility / lifetime scans */
const SCAN_S = 0.25;
/** a grab with no answer is given up after (ms) */
const GRAB_WAIT_MS = 5000;
/** a prompt-line message shows for (ms) */
const SAY_MS = 3500;
export const PICK_PRIORITY = PRIORITY.pickUp - 25;

interface Ground {
  id: number;
  thing: DropThing;
  x: number;
  y: number;
  z: number;
  yaw: number;
  born: number;
  obj: THREE.Object3D | null;
  grabT: number;
  gone: boolean;
}

const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

interface InFlight {
  thing: DropThing;
  room: string;
}

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
export function vouchedTaken(dv: unknown, n: number): boolean {
  return Array.isArray(dv) && dv.length >= 2 && dv.slice(2).includes(n);
}
/** Welcome.dv says the room handled every drop from lo to hi, n among them, and did not take n: it never reached the ground */
export function vouchedNotTaken(dv: unknown, n: number): boolean {
  return Array.isArray(dv) && dv.length >= 2 && dv.every(isInt) && n >= dv[0] && n <= dv[1] && !dv.slice(2).includes(n);
}

export class DropGlue {
  private group = new THREE.Group();
  readonly items: Ground[] = [];
  private localId = -1;
  private nonce = 1 + Math.floor(Math.random() * 1e6);
  private pending = new Map<number, InFlight>();
  private limbo = new Map<number, InFlight>();
  private room = "";
  private view = { cam: new THREE.Vector3(), frustum: new THREE.Frustum() };
  private scanT = 0;
  private near = new Float64Array(MAX_DRAWN_LOW);
  private wasOnline = false;
  private lastState: SimState | null = null;
  private saySeq = -1;
  private sayText = "";
  private sayUntil = 0;
  readonly stats = { sent: 0, refused: 0, asked: 0, grabbed: 0, lost: 0 };

  constructor(private o: DropOptions) {
    this.group.name = "drops";
    o.scene.add(this.group);
    registerAction({
      id: "drops:pick",
      priority: PICK_PRIORITY,
      // a thing at your feet never hides a door, a car or a person: those keep E, this becomes Hold E beside them
      minor: true,
      label: (s) => {
        const g = this.target(s);
        return g ? `Pick up ${thingName(g.thing)}` : null;
      },
      at: (s) => {
        const g = this.target(s);
        return g ? { x: g.x, y: g.y, z: g.z } : null;
      },
      run: (s) => {
        const g = this.target(s);
        return g ? this.grab(s, g) : false;
      },
    });
  }

  readonly wheel: WheelDrop = {
    label: (s, what) => {
      const src = dropSource(s, what);
      return !src ? null : "why" in src || !this.online() ? "can't drop" : "drop it";
    },
    run: (what) => {
      if (!this.online()) return this.say("Nobody here to pick it up: you keep it.");
      this.o.commands.push({ type: "drops", cmd: { a: "out", what } });
    },
  };

  prompt(): string | null {
    return performance.now() < this.sayUntil ? this.sayText : null;
  }

  private say(text: string): void {
    this.sayText = text;
    this.sayUntil = performance.now() + SAY_MS;
  }

  private online(): boolean {
    const n = this.o.net;
    return n.client.isOnline && !!(n.serverFx & FX_DROPS);
  }

  private target(s: SimState): Ground | null {
    const p = s.player;
    if ((p.mode !== "walk" && p.mode !== "ski") || s.interior || (s.brawl?.downT ?? 0) > 0) return null;
    let best: Ground | null = null,
      bd = REACH;
    for (const g of this.items) {
      if (g.grabT || g.gone || Math.abs(g.y - p.y) > REACH_Y) continue;
      const d = Math.hypot(g.x - p.x, g.z - p.z);
      if (d < bd) (bd = d), (best = g);
    }
    return best;
  }

  private grab(s: SimState, g: Ground): boolean {
    const why = canTake(s, g.thing);
    if (why) {
      this.say(why);
      return true;
    }
    if (g.id < 0) {
      this.remove(g);
      this.o.commands.push({ type: "drops", cmd: { a: "in", thing: g.thing } });
      return true;
    }
    if (!this.online()) return false;
    if (!this.o.net.client.send([DROP_TAG, OP_GRAB, g.id])) return false;
    g.grabT = performance.now();
    this.stats.asked++;
    return true;
  }

  onWire(m: unknown[]): void {
    const op = m[1];
    if (op === OP_DROP) {
      const d = validWireDrop(m, 3);
      if (!d) return;
      const nonce = m[2];
      if (typeof nonce === "number" && nonce && this.pending.delete(nonce)) this.stats.sent++;
      if (this.items.some((q) => q.id === d[0])) return;
      this.add(d[0], { code: d[2], a: d[7], b: d[8] }, d[3] / 100, d[5] / 100, (d[6] / 4096) * Math.PI * 2, d[9]);
    } else if (op === OP_GONE) {
      const id = m[2],
        taker = m[3];
      const i = this.items.findIndex((q) => q.id === id);
      if (i < 0) return;
      const g = this.items[i];
      if (taker && taker === this.o.net.selfId) {
        this.remove(g);
        this.stats.grabbed++;
        this.o.commands.push({ type: "drops", cmd: { a: "in", thing: g.thing } });
        return;
      }
      if (g.grabT) this.say(taker ? "Someone was quicker." : "It's gone.");
      // someone picked it up: it goes with them. Cleared away (the room's cap or its time): out of sight only
      if (taker) this.remove(g);
      else this.fade(g);
    } else if (op === OP_NOGRAB) {
      const g = this.items.find((q) => q.id === m[2]);
      if (!g || !g.grabT) return;
      g.grabT = 0;
      this.scanT = 0;
      this.say("Not from there. Step right up to it.");
    } else if (op === OP_REFUSED) {
      // our drop never reached the ground: it comes back to us (or stays at our feet if it no longer fits)
      const t = typeof m[2] === "number" ? this.pending.get(m[2]) : undefined;
      if (!t) return;
      this.pending.delete(m[2] as number);
      this.stats.refused++;
      this.giveBack(t.thing);
    }
  }

  onWelcome(w: Welcome): void {
    this.clearRoom();
    const fx = (w.fx ?? 0) & FX_DROPS;
    if (fx)
      for (const v of w.drops ?? []) {
        const d = Array.isArray(v) ? validWireDrop(v) : null;
        if (d) this.add(d[0], { code: d[2], a: d[7], b: d[8] }, d[3] / 100, d[5] / 100, (d[6] / 4096) * Math.PI * 2, d[9]);
      }
    // drops sent just before the line went. Back only what the room they were sent to vouches it handled and never
    // record) is lost, never copied: it may be lying in the room, or in someone's pocket by now
    for (const [n, t] of this.pending) this.limbo.set(n, t);
    this.pending.clear();
    for (const [n, t] of this.limbo) {
      const there = !!fx && !!t.room && t.room === w.room;
      if (there && vouchedNotTaken(w.dv, n)) this.giveBack(t.thing);
      else if (!(there && vouchedTaken(w.dv, n))) this.stats.lost++;
    }
    this.limbo.clear();
    this.room = typeof w.room === "string" ? w.room : "";
  }

  /** a drop of ours that never reached the room: back into the inventory (or at our feet if it no longer fits) */
  private giveBack(t: DropThing): void {
    this.o.commands.push({ type: "drops", cmd: { a: "in", thing: t, back: true } });
  }

  private clearRoom(): void {
    for (let i = this.items.length - 1; i >= 0; i--) if (this.items[i].id > 0) this.remove(this.items[i]);
    for (const [n, t] of this.pending) this.limbo.set(n, t);
    this.pending.clear();
  }

  private add(id: number, thing: DropThing, x: number, z: number, yaw: number, ageMs: number): Ground {
    const g: Ground = { id, thing, x, y: this.o.world.heightAt(x, z), z, yaw, born: performance.now() - ageMs, obj: null, grabT: 0, gone: false };
    this.items.push(g);
    this.scanT = 0;
    return g;
  }

  private remove(g: Ground): void {
    const i = this.items.indexOf(g);
    if (i >= 0) this.items.splice(i, 1);
    if (g.obj) this.group.remove(g.obj);
    g.obj = null;
  }

  private fade(g: Ground): void {
    g.gone = true;
    g.grabT = 0;
    if (!g.obj) this.remove(g);
    else this.scanT = 0;
  }

  update(dt: number): void {
    const s = this.o.getState();
    if (s !== this.lastState) {
      // a trip started or loaded: an outbox in a save is a leftover, never sent again (no copies)
      this.lastState = s;
      if (s.drops) s.drops.out.length = 0;
      this.saySeq = s.drops?.saySeq ?? 0;
    }
    const online = this.online();
    if (this.wasOnline && !online) this.clearRoom();
    this.wasOnline = online;
    const d = s.drops;
    if (d) {
      if (d.saySeq !== this.saySeq) {
        this.saySeq = d.saySeq;
        if (d.say) this.say(d.say);
      }
      if (d.out.length) this.drain(s, online);
    }
    const now = performance.now();
    for (const g of this.items) if (g.grabT && now - g.grabT > GRAB_WAIT_MS) g.grabT = 0;
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = SCAN_S;
      this.scan(s, now);
    }
  }

  private drain(s: SimState, online: boolean): void {
    const out = dropsOf(s).out;
    for (const t of out) {
      const thing: DropThing = { code: t.code, a: t.a, b: t.b };
      if (online && !t.local) {
        const n = this.nonce++;
        const y = this.o.world.heightAt(t.x, t.z);
        const yaw = Math.round(((((t.yaw / (Math.PI * 2)) % 1) + 1) % 1) * 4096) & 4095;
        const sent = this.o.net.client.send([DROP_TAG, OP_DROP, n, t.code, Math.round(t.x * 100), Math.round(y * 100), Math.round(t.z * 100), yaw, t.a, t.b]);
        // never sent (the line just went): it stays with us; sent: it is the room's to answer for
        if (sent) this.pending.set(n, { thing, room: this.room });
        else this.giveBack(thing);
      } else if (!t.local) {
        this.giveBack(thing);
      } else this.add(this.localId--, thing, t.x, t.z, t.yaw, 0);
    }
    out.length = 0;
    // the thing has left the inventory for good: a reload must not find it there again
    this.o.save();
  }

  private scan(s: SimState, now: number): void {
    const p = s.player;
    const low = !!this.o.low?.();
    const r = low ? this.nearCut(p.x, p.z) : VIEW_R;
    const cam = this.o.camera;
    cam.updateMatrixWorld();
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.view.frustum.setFromProjectionMatrix(_m);
    cam.getWorldPosition(this.view.cam);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const g = this.items[i];
      const d = Math.hypot(g.x - p.x, g.z - p.z);
      const old = now - g.born > DROP_LIFE_MS && !g.grabT;
      if ((g.gone || old) && (s.interior || !g.obj || unseen(this.view, g.x, g.y, g.z, GONE_FAR))) {
        this.remove(g);
        if (old && !g.gone) this.stats.lost++;
        continue;
      }
      if (g.gone) continue;
      const want = d < r && !s.interior;
      if (want && !g.obj) g.obj = this.place(g, low);
      else if (!want && g.obj) {
        this.group.remove(g.obj);
        g.obj = null;
      }
      if (g.obj) g.obj.visible = !g.grabT;
    }
  }

  /** low graphics: the draw range that keeps it to the nearest MAX_DRAWN_LOW things within VIEW_R_LOW */
  private nearCut(px: number, pz: number): number {
    const near = this.near;
    let n = 0;
    for (const g of this.items) {
      if (g.gone) continue;
      const d = Math.hypot(g.x - px, g.z - pz);
      if (d >= VIEW_R_LOW || (n === MAX_DRAWN_LOW && d >= near[n - 1])) continue;
      let i = n < MAX_DRAWN_LOW ? n++ : n - 1;
      while (i > 0 && near[i - 1] > d) near[i] = near[--i];
      near[i] = d;
    }
    return n < MAX_DRAWN_LOW ? VIEW_R_LOW : near[n - 1] + 1e-6;
  }

  private place(g: Ground, low: boolean): THREE.Object3D {
    const o = dropModel(g.thing, !low);
    o.position.set(g.x, g.y, g.z);
    this.o.world.normalAt(g.x, g.z, _n);
    o.quaternion.setFromUnitVectors(_up, _n).multiply(_q.setFromAxisAngle(_up, g.yaw));
    if (Math.floor(g.thing.code / 100) * 100 === CODE_SKIS) o.position.y += 0.04;
    this.group.add(o);
    return o;
  }

  forEachDrop(fn: (x: number, y: number, z: number, kind: DropKind) => void): void {
    for (const g of this.items) if (!g.gone && !g.grabT) fn(g.x, g.y, g.z, dropKind(g.thing.code));
  }

  debug(): { id: number; code: number; a: number; b: number; name: string; x: number; y: number; z: number; drawn: boolean; local: boolean; gone: boolean }[] {
    const p = this.o.getState().player;
    return this.items
      .map((g) => ({
        id: g.id,
        code: g.thing.code,
        a: g.thing.a,
        b: g.thing.b,
        name: thingName(g.thing),
        x: +g.x.toFixed(2),
        y: +g.y.toFixed(2),
        z: +g.z.toFixed(2),
        drawn: !!g.obj,
        local: g.id < 0,
        gone: g.gone,
      }))
      .filter((q) => !q.gone)
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  }

  dispose(): void {
    this.o.scene.remove(this.group);
  }
}
