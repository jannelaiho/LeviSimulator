/**
 * Dropped things on the ground: what this player sees and picks up, and the talk with the room about them.
 *
 *  - Dropping: G on the equipment wheel (a long touch on a fan slot) pushes a "drops" command; the sim moves the
 *    thing into its outbox, and this glue drains the outbox in the same frame: online (the room announced FX_DROPS)
 *    it goes to the room, which puts it down and tells everyone; offline it lies here for this session only. The
 *    trip is saved straight after, so reloading cannot bring the thing back into the inventory as a copy.
 *  - Picking up: E (a minor pick-up: it never takes E from a door, a car or a person). Online the room decides who
 *    gets it; only the winner's sim adds it. A thing that no longer fits stays at the winner's feet.
 *  - Lifetime: past DROP_LIFE_MS a thing is cleared away once nobody here can see it; the room forgets it later.
 * It deliberately has no HUD of its own: every line goes on the prompt line.
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { Welcome } from "../net/protocol";
import { FX_DROPS } from "../net/protocol";
import type { Net } from "../net";
import { PRIORITY, registerAction } from "../player/actions";
import type { WheelDrop } from "../player/wheels";
import { CODE_SKIS, DROP_LIFE_MS, DROP_TAG, OP_DROP, OP_GONE, OP_GRAB, OP_REFUSED, validWireDrop } from "./proto";
import { canTake, dropSource, dropsOf, thingName, type DropThing } from "./sim";
import { dropModel } from "./models";

export interface DropOptions {
  scene: THREE.Scene;
  camera: THREE.Camera;
  world: { heightAt(x: number, z: number): number; normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 };
  net: Net;
  commands: Command[];
  getState: () => SimState;
  /** save the trip now (after a drop or a pick-up) */
  save: () => void;
}

/** draw things within this range (m) */
const VIEW_R = 70;
/** pick-up reach (m) and height window (m) */
const REACH = 1.8;
const REACH_Y = 1.7;
/** past their lifetime, things this far away are out of sight whatever the camera does (m) */
const GONE_FAR = 45;
/** seconds between visibility / lifetime scans */
const SCAN_S = 0.25;
/** a grab with no answer is given up after (ms) */
const GRAB_WAIT_MS = 5000;
/** a prompt-line message shows for (ms) */
const SAY_MS = 3500;
/** the pick-up's place in the E ranking: just under the other pick-ups (found things, crime spawns) */
export const PICK_PRIORITY = PRIORITY.pickUp - 25;

interface Ground {
  /** the room's id (online) or a negative local id */
  id: number;
  thing: DropThing;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** performance.now() when it was dropped */
  born: number;
  obj: THREE.Object3D | null;
  /** performance.now() of our grab still waiting for the room (0 = none) */
  grabT: number;
}

const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere();

export class DropGlue {
  private group = new THREE.Group();
  /** everything lying about that this player knows of */
  readonly items: Ground[] = [];
  private localId = -1;
  private nonce = 1 + Math.floor(Math.random() * 1e6);
  /** our drops sent to the room, by nonce, until it answers */
  private pending = new Map<number, DropThing>();
  private scanT = 0;
  private wasOnline = false;
  private lastState: SimState | null = null;
  private saySeq = -1;
  private sayText = "";
  private sayUntil = 0;
  /** counters for tests */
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

  /** the wheel's drop route (src/player/wheels.ts) */
  readonly wheel: WheelDrop = {
    label: (s, what) => {
      const src = dropSource(s, what);
      return !src ? null : "why" in src ? "can't drop" : "drop it";
    },
    run: (what) => void this.o.commands.push({ type: "drops", cmd: { a: "out", what } }),
  };

  /** the line for the prompt line, while there is one */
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

  // ------------------------------------------------------------------ picking up

  /** the nearest thing within reach you could try to pick up (allocates nothing: E asks every frame) */
  private target(s: SimState): Ground | null {
    const p = s.player;
    if ((p.mode !== "walk" && p.mode !== "ski") || s.interior || (s.brawl?.downT ?? 0) > 0) return null;
    let best: Ground | null = null,
      bd = REACH;
    for (const g of this.items) {
      if (g.grabT || Math.abs(g.y - p.y) > REACH_Y) continue;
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
    g.grabT = performance.now();
    this.stats.asked++;
    this.o.net.client.send([DROP_TAG, OP_GRAB, g.id]);
    return true;
  }

  // ------------------------------------------------------------------ the room

  /** ["M", …] from the room */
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
      const mine = taker === this.o.net.selfId && g.grabT > 0;
      this.remove(g);
      if (mine) {
        this.stats.grabbed++;
        this.o.commands.push({ type: "drops", cmd: { a: "in", thing: g.thing } });
      } else if (g.grabT) this.say(taker ? "Someone was quicker." : "It's gone.");
    } else if (op === OP_REFUSED) {
      // our drop never reached the ground: it comes back to us (or stays at our feet if it no longer fits)
      const t = typeof m[2] === "number" ? this.pending.get(m[2]) : undefined;
      if (!t) return;
      this.pending.delete(m[2] as number);
      this.stats.refused++;
      this.o.commands.push({ type: "drops", cmd: { a: "in", thing: t, back: true } });
    }
  }

  /** joined a room: what lies about there (a room without FX_DROPS has nothing for us) */
  onWelcome(w: Welcome): void {
    this.clearRoom();
    if (!((w.fx ?? 0) & FX_DROPS)) return;
    for (const v of w.drops ?? []) {
      const d = Array.isArray(v) ? validWireDrop(v) : null;
      if (d) this.add(d[0], { code: d[2], a: d[7], b: d[8] }, d[3] / 100, d[5] / 100, (d[6] / 4096) * Math.PI * 2, d[9]);
    }
  }

  /** forget the room's things (left it / offline); our own local ones stay */
  private clearRoom(): void {
    for (let i = this.items.length - 1; i >= 0; i--) if (this.items[i].id > 0) this.remove(this.items[i]);
    // a drop on its way when the line went: the room has it (it answers a refusal at once), so nothing comes back
    this.pending.clear();
  }

  private add(id: number, thing: DropThing, x: number, z: number, yaw: number, ageMs: number): Ground {
    const g: Ground = { id, thing, x, y: this.o.world.heightAt(x, z), z, yaw, born: performance.now() - ageMs, obj: null, grabT: 0 };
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

  // ------------------------------------------------------------------ per frame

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
        if (this.nonce > 0x7fffffff) this.nonce = 1;
        this.pending.set(n, thing);
        const y = this.o.world.heightAt(t.x, t.z);
        const yaw = Math.round(((((t.yaw / (Math.PI * 2)) % 1) + 1) % 1) * 4096) & 4095;
        this.o.net.client.send([DROP_TAG, OP_DROP, n, t.code, Math.round(t.x * 100), Math.round(y * 100), Math.round(t.z * 100), yaw, t.a, t.b]);
      } else this.add(this.localId--, thing, t.x, t.z, t.yaw, 0);
    }
    out.length = 0;
    // the thing has left the inventory for good: a reload must not find it there again
    this.o.save();
  }

  private scan(s: SimState, now: number): void {
    const p = s.player;
    const cam = this.o.camera;
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const g = this.items[i];
      const d = Math.hypot(g.x - p.x, g.z - p.z);
      if (now - g.born > DROP_LIFE_MS && !g.grabT) {
        _sphere.center.set(g.x, g.y + 0.3, g.z);
        _sphere.radius = 1;
        if (d > GONE_FAR || s.interior || !_frustum.intersectsSphere(_sphere)) {
          this.remove(g);
          this.stats.lost++;
          continue;
        }
      }
      const want = d < VIEW_R && !s.interior;
      if (want && !g.obj) g.obj = this.place(g);
      else if (!want && g.obj) {
        this.group.remove(g.obj);
        g.obj = null;
      }
      if (g.obj) g.obj.visible = !g.grabT;
    }
  }

  /** the thing's object, standing on the ground (World.heightAt already includes a road's surface) */
  private place(g: Ground): THREE.Object3D {
    const o = dropModel(g.thing);
    o.position.set(g.x, g.y, g.z);
    if (Math.floor(g.thing.code / 100) * 100 === CODE_SKIS) {
      // skis lie flat along the slope
      this.o.world.normalAt(g.x, g.z, _n);
      o.quaternion.setFromUnitVectors(_up, _n).multiply(_q.setFromAxisAngle(_up, g.yaw));
      o.position.y += 0.04;
    } else o.rotation.y = g.yaw;
    this.group.add(o);
    return o;
  }

  /** For tests (window.__levi.drops): what lies about, nearest first. */
  debug(): { id: number; code: number; a: number; b: number; name: string; x: number; y: number; z: number; drawn: boolean; local: boolean }[] {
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
      }))
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  }

  dispose(): void {
    this.o.scene.remove(this.group);
  }
}
