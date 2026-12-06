/**
 * (snowball) Flying snowballs: a point mass with quadratic air drag (relative to the wind) and gravity,
 * integrated with a fixed step from its launch instant on the shared clock. Every client that knows the launch
 * (point, velocity, time) flies exactly the same arc at the same instant (a late message just catches up), so
 * two screens agree on where the ball is. Collisions are checked every step against the local player, the other
 * players as drawn, snow-fort blocks and fighters (src/snowball/fight.ts), NPCs, cars, poliisi vans, walls,
 * street props and the ground; the owner of the result decides what it means (src/snowball/index.ts).
 */
import * as THREE from "three";
import type { World } from "../types";
import type { Body, NpcSystem } from "../npc";
import type { SimState } from "../sim";
import { VEHICLE_SPECS } from "../sim/vehicle";
import { propPhysicsRegistry } from "../world/propPhysics";
import type { Knockable } from "../world/props";

/** fixed integration step (s) */
export const H = 1 / 120;
export const G = 9.81;

export interface BallSpec {
  /** collision radius (m), a little more than the ball for a forgiving hit */
  r: number;
  /** drawn radius (m) */
  draw: number;
  mass: number;
  /** quadratic drag k = rho Cd A / 2m (1/m) */
  k: number;
  vmin: number;
  vmax: number;
}
/** hand-sized: ~0.16 kg, 9 cm across */
export const SMALL: BallSpec = { r: 0.06, draw: 0.045, mass: 0.16, k: 0.013, vmin: 10, vmax: 19 };
/** packed big one: ~0.5 kg, 15 cm across: slower, flatter-falling, hits harder */
export const BIG: BallSpec = { r: 0.09, draw: 0.075, mass: 0.5, k: 0.0095, vmin: 8, vmax: 14 };

/** One integration step (deterministic: the same inputs give the same numbers on every client). */
export function stepBall(b: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, k: number, wx: number, wz: number): void {
  // drag acts on the velocity relative to the air
  let ux = b.vx - wx,
    uy = b.vy,
    uz = b.vz - wz;
  const sp = Math.sqrt(ux * ux + uy * uy + uz * uz);
  const f = 1 / (1 + k * sp * H);
  ux *= f;
  uy *= f;
  uz *= f;
  b.vx = ux + wx;
  b.vy = uy - G * H;
  b.vz = uz + wz;
  b.x += b.vx * H;
  b.y += b.vy * H;
  b.z += b.vz * H;
}

/** Wire precision: launch point in cm, velocity in cm/s (the thrower flies the quantised numbers too). */
export const qPos = (v: number) => Math.round(v * 100) / 100;
export const qVel = (v: number) => Math.max(-30, Math.min(30, Math.round(v * 100) / 100));

export type HitKind = "snow" | "ground" | "wall" | "car" | "police" | "fort" | "body" | "remote" | "self" | "fighter" | "prop";

export interface BallHit {
  kind: HitKind;
  x: number;
  y: number;
  z: number;
  /** surface normal (walls, cars, ground) / the direction back towards the thrower (bodies) */
  nx: number;
  ny: number;
  nz: number;
  head: boolean;
  body?: Body;
  remote?: number;
  slot?: number;
  /** fort: which block */
  block?: number;
  /** speed at impact (m/s) */
  speed: number;
}

export interface Ball {
  /** owner player id (0 = an NPC) */
  owner: number;
  /** -1 = a player's; 0..15 = fighter slot in the match; -2 = an NPC throwing back (local only) */
  npc: number;
  big: boolean;
  spec: BallSpec;
  /** launch instant (clock ms) */
  t0: number;
  steps: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wz: number;
  done: boolean;
  /** thrown by the local player */
  mine: boolean;
  /** match NPC throw that was decided as a hit on another NPC: flies over the forts (it was a lob) */
  lob: boolean;
  /** NPC throws: the fighter it was decided to hit (lob) */
  aim: number;
  /** match the ball belongs to (fight key) or 0 */
  match: number;
  /** NPC throwing back at us: which body (not hit by its own ball) */
  from: Body | null;
  /** the hit / miss outcome was handled */
  hit: BallHit | null;
}

/** What the fight module offers to the balls (forts + NPC fighters). */
export interface BallTargets {
  /** a fort block hit along this step? returns the block index or -1 (writes the normal) */
  fortHit(x: number, y: number, z: number, r: number, n: THREE.Vector3): number;
  /** inside a fort's footprint (World.collide sees the fort solids there: the fort test decides) */
  inFort(x: number, z: number): boolean;
  /** a fighter hit? (slot or -1); `skip` = the thrower's slot; only: -1 any, -2 none, >= 0 just that one */
  fighterHit(x: number, y: number, z: number, r: number, skip: number, only: number, out: { head: boolean }): number;
}

export interface BallOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  getState: () => SimState;
  /** the local player's body as drawn (null = can't be hit: inside, out of the fight, …) */
  self: () => { x: number; y: number; z: number; h: number } | null;
  /** other players as drawn: id, feet position, height */
  others: () => Iterable<{ id: number; x: number; y: number; z: number; h: number }>;
  selfId: () => number;
  targets: BallTargets | null;
}

const MAX = 96;
const MAX_AGE = 6;
const _n = new THREE.Vector3(),
  _p = new THREE.Vector3(),
  _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _s = new THREE.Vector3();
const NEAR: Knockable[] = [];
const roofH = (k: string): number =>
  k === "van" || k === "police" ? 1.95 : k === "snowcat" ? 2.8 : k === "snowmobile" ? 0.95 : k === "kicksled" ? 0.85 : k === "pickup" ? 1.7 : 1.45;

export class Balls {
  readonly list: Ball[] = [];
  private mesh: THREE.InstancedMesh;
  private bodies: Body[] = [];
  private all: Body[] = [];
  private vans: { x: number; z: number }[] = [];
  /** test counters */
  readonly stats = { thrown: 0, remote: 0, npc: 0, hits: {} as Record<string, number>, late: 0 };
  /** Debug / tests: called after every simulation step of every ball. */
  onStep: ((b: Ball) => void) | null = null;
  /** called for every impact (the ball is done after it) */
  onHit: ((b: Ball, h: BallHit) => void) | null = null;

  constructor(private o: BallOptions) {
    const mat = new THREE.MeshLambertMaterial({ color: "#f4f8ff", emissive: new THREE.Color("#3a4560") });
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = "snowballs";
    o.scene.add(this.mesh);
  }

  /** A new ball in the air (launch values already quantised for players' throws). */
  launch(p: Omit<Ball, "steps" | "done" | "hit" | "spec">): Ball {
    const b: Ball = { ...p, spec: p.big ? BIG : SMALL, steps: 0, done: false, hit: null };
    if (this.list.length >= MAX) this.list.shift();
    this.list.push(b);
    if (b.npc >= 0 || b.npc === -2) this.stats.npc++;
    else if (b.mine) this.stats.thrown++;
    else this.stats.remote++;
    return b;
  }

  /** the ball of `owner` launched at t0 (±2 ms) */
  find(owner: number, t0: number): Ball | null {
    for (const b of this.list) if (b.owner === owner && Math.abs(b.t0 - t0) <= 2) return b;
    return null;
  }

  /** advance every ball to clock time `now` (ms) */
  update(now: number): void {
    const s = this.o.getState();
    if (this.list.length) {
      this.o.npcs.hittables(this.all); // people + moving skiers
      for (const o of this.o.npcs.bodies) if ((o.kind === "bear" || o.kind === "moose" || o.kind === "wild") && !this.all.includes(o)) this.all.push(o);
      this.vans.length = 0;
      try {
        for (const v of this.o.npcs.police.debug().vans) this.vans.push({ x: v.x, z: v.z });
      } catch {
        /* no police */
      }
    }
    for (const b of this.list) {
      if (b.done) continue;
      const want = Math.floor((now - b.t0) / 1000 / H);
      if (want - b.steps > 2.5 / H) {
        // the message came in very late: it has landed somewhere long ago
        this.stats.late++;
        b.done = true;
        continue;
      }
      if (want <= b.steps) continue;
      this.gather(b);
      while (b.steps < want && !b.done) {
        stepBall(b, b.spec.k, b.wx, b.wz);
        b.steps++;
        this.onStep?.(b);
        const h = this.collide(b, s);
        if (h) {
          b.done = true;
          b.hit = h;
          this.stats.hits[h.kind] = (this.stats.hits[h.kind] ?? 0) + 1;
          this.onHit?.(b, h);
        } else if (b.steps * H > MAX_AGE) b.done = true;
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].done) this.list.splice(i, 1);
    // draw
    let n = 0;
    for (const b of this.list) {
      if (b.steps === 0) continue;
      const r = b.spec.draw;
      _m.compose(_p.set(b.x, b.y, b.z), _q.identity(), _s.set(r, r * 0.95, r));
      this.mesh.setMatrixAt(n++, _m);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** NPC bodies that could be in this ball's way this frame */
  private gather(b: Ball): void {
    this.bodies.length = 0;
    for (const o of this.all) {
      if (Math.abs(o.x - b.x) > 6 || Math.abs(o.z - b.z) > 6 || o === b.from) continue;
      if ((!o.role && o.kind !== "wild") || o.role === "driver" || o.role === "game") continue;
      this.bodies.push(o);
    }
  }

  private collide(b: Ball, s: SimState): BallHit | null {
    const r = b.spec.r;
    const x = b.x,
      y = b.y,
      z = b.z;
    const sp = Math.hypot(b.vx, b.vy, b.vz);
    const hl = Math.hypot(b.vx, b.vz) || 1;
    const bx = -b.vx / hl,
      bz = -b.vz / hl;
    const mk = (kind: HitKind, nx: number, ny: number, nz: number, head = false): BallHit => ({ kind, x, y, z, nx, ny, nz, head, speed: sp });
    const fresh = b.steps < 6; // leaving the hand: not the thrower
    // the local player (not their own ball)
    const me = this.o.self();
    if (me && !(b.mine && b.npc === -1) && !(fresh && b.owner === this.o.selfId() && b.npc === -1)) {
      if (Math.abs(me.x - x) < 0.5 && Math.abs(me.z - z) < 0.5 && Math.hypot(me.x - x, me.z - z) < 0.3 + r && y > me.y - 0.05 && y < me.y + me.h + 0.08) {
        return mk("self", bx, 0, bz, y > me.y + me.h * 0.8);
      }
    }
    // other players as drawn
    for (const o of this.o.others()) {
      if (o.id === b.owner && b.npc === -1) continue;
      if (Math.abs(o.x - x) < 0.5 && Math.abs(o.z - z) < 0.5 && Math.hypot(o.x - x, o.z - z) < 0.3 + r && y > o.y - 0.05 && y < o.y + o.h + 0.08) {
        const h = mk("remote", bx, 0, bz, y > o.y + o.h * 0.8);
        h.remote = o.id;
        return h;
      }
    }
    const T = this.o.targets;
    if (T) {
      const out = { head: false };
      // NPC balls: a decided hit only meets its target, a decided miss meets no fighter (the score is the seeded coin's)
      const slot = T.fighterHit(x, y, z, r, b.npc, b.npc >= 0 ? (b.lob ? b.aim : -2) : -1, out);
      if (slot >= 0) {
        const h = mk("fighter", bx, 0, bz, out.head);
        h.slot = slot;
        return h;
      }
      if (!b.lob) {
        const blk = T.fortHit(x, y, z, r, _n);
        if (blk >= 0) {
          const h = mk("fort", _n.x, _n.y, _n.z);
          h.block = blk;
          return h;
        }
      }
    }
    // NPCs
    for (const o of this.bodies) {
      if (o.fight && (o.fight.mode === "down" || o.fight.mode === "air")) continue;
      if (Math.hypot(o.x - x, o.z - z) > o.r + r || y < o.y - 0.1 || y > o.y + o.h + 0.2) continue;
      const h = mk("body", bx, 0, bz, y > o.y + o.h * 0.82);
      h.body = o;
      return h;
    }
    const g = this.o.world.heightAt(x, z);
    // cars (sides; roofs count as the car too)
    const cars = s.drive?.vehicles;
    if (cars)
      for (const v of cars) {
        if (Math.abs(v.x - x) > 4 || Math.abs(v.z - z) > 4) continue;
        const spc = VEHICLE_SPECS[v.kind];
        if (!spc || y > v.y + roofH(v.kind) + r) continue;
        const dx = x - v.x,
          dz = z - v.z;
        const fx = -Math.sin(v.yaw),
          fz = -Math.cos(v.yaw);
        const a = dx * fx + dz * fz,
          c = dx * -fz + dz * fx;
        const ha = spc.len / 2 + r,
          hc = spc.wid / 2 + r;
        if (Math.abs(a) >= ha || Math.abs(c) >= hc) continue;
        // which face: the roof when coming down onto it, else the nearest side
        if (y > v.y + roofH(v.kind) - 0.2 && b.vy < 0) return mk(v.kind === "police" ? "police" : "car", 0, 1, 0);
        if (ha - Math.abs(a) < hc - Math.abs(c)) return mk(v.kind === "police" ? "police" : "car", fx * Math.sign(a || 1), 0, fz * Math.sign(a || 1));
        return mk(v.kind === "police" ? "police" : "car", -fz * Math.sign(c || 1), 0, fx * Math.sign(c || 1));
      }
    for (const v of this.vans) {
      if (Math.abs(v.x - x) > 3 || Math.abs(v.z - z) > 3) continue;
      if (Math.hypot(v.x - x, v.z - z) < 1.6 && y < this.o.world.heightAt(v.x, v.z) + 2.1) {
        const d = Math.hypot(x - v.x, z - v.z) || 1;
        return mk("police", (x - v.x) / d, 0, (z - v.z) / d);
      }
    }
    // walls (buildings, stalls); fort solids are the fort test's business
    if (y < g + 12 && !(T && T.inFort(x, z))) {
      _p.set(x, 0, z);
      if (this.o.world.collide(_p, r)) {
        const nx = _p.x - x,
          nz = _p.z - z,
          l = Math.hypot(nx, nz) || 1;
        // a parked poliisi van's own solid: that's the van
        for (const v of this.vans) if (Math.hypot(v.x - x, v.z - z) < 3.6 && y < this.o.world.heightAt(v.x, v.z) + 2.3) return mk("police", nx / l, 0, nz / l);
        return mk("wall", nx / l, 0, nz / l);
      }
    }
    // lamp posts, signs, benches…
    const pp = propPhysicsRegistry.current;
    if (pp && y < g + 5) {
      for (const k of pp.near(x, z, r, NEAR)) {
        const top = k.kind === "lamp" ? 5 : k.kind === "sign" || k.kind === "heater" ? 2.4 : 1.1;
        if (y > g + top) continue;
        const dx = x - k.x,
          dz = z - k.z,
          d = Math.hypot(dx, dz) || 1e-3;
        if (k.hw > 0 || d < k.r + r) return mk("prop", dx / d, 0, dz / d);
      }
    }
    if (y - r <= g) {
      this.o.world.normalAt(x, z, _n);
      b.y = g + r * 0.5;
      const h = mk(this.o.world.isOnRoad(x, z) ? "ground" : "snow", _n.x, _n.y, _n.z);
      h.y = g;
      return h;
    }
    return null;
  }

  clear(): void {
    this.list.length = 0;
    this.mesh.count = 0;
  }
}
