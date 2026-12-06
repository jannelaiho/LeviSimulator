/**
 * Knock-over physics for street furniture (benches, bins, snowmen, signs, ski racks, fences, lamps...).
 * Props.detachKnockable() hides the static merged copy and hands us its geometry; we simulate a dynamic
 * copy, leave it lying in the snow for a while and put the original back once nobody is looking
 * (far away, or too many knocked over at once).
 *
 * Three ways a prop goes down:
 *  - "body": loose things (bins, benches, racks, fences, sledges) are rigid boxes (their bounding box)
 *    with linear + angular momentum; the box corners collide with the terrain (impulse at the contact
 *    point, restitution + Coulomb friction, softer on snow than on packed road), so they tumble, bounce,
 *    slide down slopes and settle flat on whichever face they land on; then they sleep.
 *  - "pivot": bolted posts (signs, patio heaters) shear at the base and topple about it like a falling
 *    rod (alpha = 3g/2H sin theta), with the initial angular speed from the hit; they come to rest along
 *    the terrain (a downhill fall goes further than an uphill one) after a small bounce.
 *  - "lean": lamp posts are heavy and anchored: a hit bends them over to an angle that grows with the
 *    impact (a damped spring onto it); only a very hard hit snaps one off and drops it like a sign.
 * Snowmen don't fall over: they break into their three snowballs, which roll and settle on the snow.
 */
import * as THREE from "three";
import type { World } from "../types";
import { propsRegistry, type Knockable, type KnockKind } from "./props";
import { SnowPuffs } from "../fx/snowPuff";

/** How a kind of prop reacts: mass 0..1 (how much it slows a car), tall = topples about its base. */
export const KNOCK_SPEC: Record<KnockKind, { mass: number; tall: boolean; fly: number }> = {
  bench: { mass: 0.12, tall: false, fly: 0.55 },
  bin: { mass: 0.04, tall: false, fly: 0.9 },
  snowman: { mass: 0.05, tall: false, fly: 0.8 },
  sign: { mass: 0.06, tall: true, fly: 0 },
  rack: { mass: 0.15, tall: false, fly: 0.35 },
  fence: { mass: 0.06, tall: false, fly: 0.6 },
  sledge: { mass: 0.02, tall: false, fly: 1 },
  heater: { mass: 0.05, tall: true, fly: 0 },
  lamp: { mass: 0.3, tall: true, fly: 0 },
};

type Mode = "body" | "pivot" | "lean" | "debris";

interface Ball {
  mesh: THREE.Mesh;
  r: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  rest: boolean;
  /** (knock) a hat / carrot that came off with the head: no squash on landing */
  extra?: boolean;
  /** (knock) still standing on the stack of a beheaded snowman (collapse() knocks it down) */
  stand?: boolean;
}

/**
 * (knock) How a hit takes a prop down: "full" (the usual), "head" (snowman: only the head + hat + carrot come off,
 * the body stays stacked until collapse()), "bend" (sign / heater: bent over at the base like a lamp post, a later
 * collapse() snaps it off), "collapse" (listeners only: a beheaded snowman / bent sign went all the way).
 */
export type KnockHow = "full" | "head" | "bend" | "collapse";
/** (knock) every knock / collapse that happened on this client (src/props/footKnock.ts relays them to the room) */
export type KnockListener = (id: number, kind: KnockKind, dx: number, dz: number, speed: number, how: KnockHow) => void;
const HAT_GEO = new THREE.CylinderGeometry(0.16, 0.18, 0.22, 8); // (knock)
const CARROT_GEO = new THREE.ConeGeometry(0.04, 0.28, 6).rotateX(Math.PI / 2); // (knock)
const HAT_MAT = new THREE.MeshLambertMaterial({ color: 0x15171a }); // (knock)
const CARROT_MAT = new THREE.MeshLambertMaterial({ color: 0xff7a12 }); // (knock)

interface Flying {
  id: number;
  kind: KnockKind;
  root: THREE.Group;
  mode: Mode;
  /** body: centre of mass; pivot / lean: base point */
  x: number;
  y: number;
  z: number;
  /** body: linear / angular velocity (world) */
  v: THREE.Vector3;
  w: THREE.Vector3;
  /** body: half extents of the bounding box (local, about the centre of mass) */
  he: THREE.Vector3;
  /** body: inverse principal inertia (unit mass) */
  invI: THREE.Vector3;
  /** pivot / lean: angle from vertical, angular speed, rest angle, height, fall axis + direction */
  ang: number;
  angV: number;
  angMax: number;
  h: number;
  axis: THREE.Vector3;
  dx: number;
  dz: number;
  rest: boolean;
  sleepT: number;
  landT: number;
  age: number;
  /** snowman: its snowballs */
  balls: Ball[] | null;
  /** carried off (a sign ripped off its pole, src/player/crime.ts): hidden, stays down until giveBack() */
  taken?: boolean;
}

const CELL = 16;
const G = 9.81;
const SUB = 1 / 120;
const UP = new THREE.Vector3(0, 1, 0);
const Q = new THREE.Quaternion();
const QI = new THREE.Quaternion();
const N = new THREE.Vector3();
const C = new THREE.Vector3();
const R = new THREE.Vector3();
const VR = new THREE.Vector3();
const T1 = new THREE.Vector3();
const T2 = new THREE.Vector3();
const BB = new THREE.Box3();
const BB2 = new THREE.Box3();
const SNOW_MAT = new THREE.MeshLambertMaterial({ color: 0xf4f7fb });
const BALL_GEO = new THREE.SphereGeometry(1, 14, 10);

/** The live PropPhysics (src/drive/impacts.ts owns it), for glue that only needs takeAway / giveBack. */
export const propPhysicsRegistry: { current: PropPhysics | null } = { current: null };

function disposeRoot(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry !== BALL_GEO) m.geometry.dispose();
  });
}

/** world inverse inertia applied to `vec` (in place): R * invI * R^T * vec */
function applyInvI(f: Flying, vec: THREE.Vector3): THREE.Vector3 {
  QI.copy(f.root.quaternion).invert();
  vec.applyQuaternion(QI);
  vec.set(vec.x * f.invI.x, vec.y * f.invI.y, vec.z * f.invI.z);
  return vec.applyQuaternion(f.root.quaternion);
}

export class PropPhysics {
  readonly group = new THREE.Group();
  private grid = new Map<number, number[]>();
  private list: readonly Knockable[] = [];
  private flying: Flying[] = [];
  private built = false;
  private puffs: SnowPuffs;
  /** a knocked prop hit the ground (sound hook) */
  onLand: ((kind: KnockKind, x: number, y: number, z: number) => void) | null = null;
  /** (knock) called after every successful knock() / collapse() (src/props/footKnock.ts: MP relay) */
  readonly knockListeners: KnockListener[] = [];
  /** (knock) the debris of a spawnSnowman() handle was cleaned up */
  onGone: ((handle: number) => void) | null = null;

  constructor(
    scene: THREE.Scene,
    private world: World,
  ) {
    this.group.name = "knocked-props";
    scene.add(this.group);
    this.puffs = new SnowPuffs(this.group, (x, z) => world.heightAt(x, z));
    propPhysicsRegistry.current = this;
  }

  /** A knocked-over prop was picked up and carried off: hide it (it stays down until giveBack). */
  takeAway(id: number): boolean {
    const f = this.flying.find((q) => q.id === id);
    if (!f) return false;
    f.taken = true;
    f.root.visible = false;
    return true;
  }

  /**
   * A loaded save says this prop was carried off (e.g. the sign in your hands): take it down and hide it
   * without the topple animation, so the post stays empty until giveBack(). True if it is now taken.
   */
  takeAwaySilently(id: number): boolean {
    if (this.takeAway(id)) return true;
    const props = propsRegistry.current;
    const k = props?.knockables()[id];
    if (!props || !k) return false;
    const got = props.detachKnockable(id);
    if (!got) return false;
    const root = new THREE.Group();
    for (const p of got.parts) root.add(new THREE.Mesh(p.geo, p.mat));
    root.position.set(k.x, k.y, k.z);
    root.visible = false;
    this.group.add(root);
    const f = this.blank(k, root, "pivot");
    f.rest = true;
    f.taken = true;
    this.flying.push(f);
    return true;
  }

  /** Put a carried-off prop back up where it stood (its spot respawned). */
  giveBack(id: number): void {
    const i = this.flying.findIndex((q) => q.id === id && q.taken);
    if (i < 0) return;
    this.remove(i);
    propsRegistry.current?.restoreKnockable(id);
  }

  private remove(i: number): void {
    const f = this.flying[i];
    this.group.remove(f.root);
    disposeRoot(f.root);
    if (f.balls) for (const b of f.balls) this.group.remove(b.mesh);
    if (f.id < 0) this.onGone?.(f.id); // (knock) a built snowman's lumps melted away
    this.flying.splice(i, 1);
  }

  private key(cx: number, cz: number): number {
    return (cx + 4096) * 8192 + (cz + 4096);
  }

  private build(): boolean {
    if (this.built) return true;
    const props = propsRegistry.current;
    if (!props) return false;
    this.list = props.knockables();
    for (const k of this.list) {
      const reach = k.r + k.hw;
      const x0 = Math.floor((k.x - reach) / CELL),
        x1 = Math.floor((k.x + reach) / CELL);
      const z0 = Math.floor((k.z - reach) / CELL),
        z1 = Math.floor((k.z + reach) / CELL);
      for (let cz = z0; cz <= z1; cz++)
        for (let cx = x0; cx <= x1; cx++) {
          const key = this.key(cx, cz);
          let a = this.grid.get(key);
          if (!a) this.grid.set(key, (a = []));
          a.push(k.id);
        }
    }
    this.built = true;
    return true;
  }

  /** Standing knockables within `r` of (x, z) (distance to the prop's centre line minus its radius). */
  near(x: number, z: number, r: number, out: Knockable[] = []): Knockable[] {
    out.length = 0;
    if (!this.build()) return out;
    const props = propsRegistry.current!;
    const x0 = Math.floor((x - r) / CELL),
      x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL),
      z1 = Math.floor((z + r) / CELL);
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const a = this.grid.get(this.key(cx, cz));
        if (!a) continue;
        for (const id of a) {
          const k = this.list[id];
          if (out.includes(k) || props.knockedDown(id)) continue;
          if (knockDist(k, x, z) < r) out.push(k);
        }
      }
    return out;
  }

  private blank(k: Knockable, root: THREE.Group, mode: Mode): Flying {
    return {
      id: k.id,
      kind: k.kind,
      root,
      mode,
      x: k.x,
      y: k.y,
      z: k.z,
      v: new THREE.Vector3(),
      w: new THREE.Vector3(),
      he: new THREE.Vector3(0.3, 0.3, 0.3),
      invI: new THREE.Vector3(1, 1, 1),
      ang: 0,
      angV: 0,
      angMax: Math.PI / 2,
      h: 2,
      axis: new THREE.Vector3(1, 0, 0),
      dx: 0,
      dz: 1,
      rest: false,
      sleepT: 0,
      landT: 0,
      age: 0,
      balls: null,
    };
  }

  /**
   * Knock a prop over, pushed along (dx, dz) (unit) at `speed` m/s. Returns false if it is already down.
   */
  knock(k: Knockable, dx: number, dz: number, speed: number, how: KnockHow = "full"): boolean {
    // (knock) how
    const props = propsRegistry.current;
    if (!props) return false;
    const got = props.detachKnockable(k.id);
    if (!got) return false;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    speed = Math.max(0, Math.min(40, speed || 0));
    const root = new THREE.Group();
    const inner = new THREE.Group();
    root.add(inner);
    BB.makeEmpty();
    for (const p of got.parts) {
      const m = new THREE.Mesh(p.geo, p.mat);
      m.castShadow = false;
      inner.add(m);
      if (!p.geo.boundingBox) p.geo.computeBoundingBox();
      BB2.copy(p.geo.boundingBox!);
      if (!BB2.isEmpty()) BB.union(BB2);
    }
    if (BB.isEmpty()) BB.set(T1.set(-0.3, 0, -0.3), T2.set(0.3, 1, 0.3));
    const sp = KNOCK_SPEC[k.kind];
    const height = Math.max(0.3, BB.max.y);
    const lampSnap = k.kind === "lamp" && speed > 17;
    const bend = how === "bend" && sp.tall && k.kind !== "lamp"; // (knock) a sign / heater bent over on foot
    const mode: Mode = k.kind === "snowman" ? "debris" : (k.kind === "lamp" && !lampSnap) || bend ? "lean" : sp.tall ? "pivot" : "body";
    const f = this.blank(k, root, mode);
    f.dx = dx;
    f.dz = dz;
    f.h = height;
    // the top falls towards the push: rotation axis = up x push
    f.axis.set(dz, 0, -dx).normalize();
    this.group.add(root);
    if (mode === "pivot" || mode === "lean") {
      root.position.set(k.x, k.y, k.z);
      // rest angle: lying along the terrain in the fall direction
      const reach = height * 0.9;
      const rise = this.world.heightAt(k.x + dx * reach, k.z + dz * reach) - k.y;
      f.angMax = Math.PI / 2 - Math.atan2(rise, reach);
      if (bend) {
        // (knock) kicked / shoved on foot: a bent post, not a felled one
        f.angMax = Math.min(0.6, 0.15 + speed * 0.05);
        f.angV = speed * 0.08;
      } else if (mode === "lean") {
        // the post bends at the base: the harder the hit, the further it leans (never past ~40 deg)
        f.angMax = Math.min(0.7, 0.05 + speed * 0.035);
        f.angV = speed * 0.06;
      } else {
        // angular speed of the post from the hit (a push at ~1/3 of its height), a slow nudge still tips it
        f.angV = Math.min(6, 0.5 + (speed * 0.9) / height);
      }
    } else if (mode === "body") {
      BB.getCenter(C);
      BB.getSize(T1).multiplyScalar(0.5);
      f.he.set(Math.max(0.05, T1.x), Math.max(0.05, T1.y), Math.max(0.05, T1.z));
      const a2 = f.he.x * f.he.x,
        b2 = f.he.y * f.he.y,
        c2 = f.he.z * f.he.z;
      f.invI.set(3 / (b2 + c2), 3 / (a2 + c2), 3 / (a2 + b2));
      inner.position.copy(C).negate();
      f.x = k.x + C.x;
      f.y = k.y + C.y + 0.01;
      f.z = k.z + C.z;
      root.position.set(f.x, f.y, f.z);
      const v = speed * sp.fly;
      // the struck point is low on the prop: it is shoved along and up a little, the top trips over
      const lift = Math.min(6, 0.6 + v * 0.3);
      const jit = (Math.random() - 0.5) * 0.25;
      f.v.set((dx - dz * jit) * v, lift, (dz + dx * jit) * v);
      f.w.copy(f.axis).multiplyScalar(Math.min(14, (v * 0.9) / Math.max(0.25, f.he.y * 2)));
      f.w.y += (Math.random() - 0.5) * v * 0.25;
    } else {
      // snowman: hide the static figure, three snowballs take over
      root.visible = false;
      root.position.set(k.x, k.y, k.z);
      const rad = Math.max(0.12, Math.min((BB.max.x - BB.min.x) / 2, (BB.max.z - BB.min.z) / 2, height * 0.24));
      this.makeBalls(f, k.x, k.y, k.z, [rad, rad * 0.72, rad * 0.5], dx, dz, speed * sp.fly, how === "head" ? 2 : 0, SNOW_MAT, true, true); // (knock) helper, head-only
      this.puffs.spawn(k.x, k.z, Math.min(1.5, (how === "head" ? 0.3 : 0.6) + speed * 0.06), dx, dz);
    }
    this.flying.push(f);
    for (const l of this.knockListeners) l(k.id, k.kind, dx, dz, speed, bend ? "bend" : how === "head" && mode === "debris" ? "head" : "full"); // (knock)
    return true;
  }

  /**
   * (knock) Snowman lumps: balls stacked from base y (radii bottom-up), the first `keep` stay standing (rest), the
   * rest fly along (dx, dz) at v; a hat / carrot come off with the head (left lying on the snow).
   */
  private makeBalls(
    f: Flying,
    x: number,
    y0: number,
    z: number,
    rs: number[],
    dx: number,
    dz: number,
    v: number,
    keep: number,
    mat: THREE.Material,
    hat: boolean | number,
    carrot: boolean,
    lean = 0,
  ): void {
    let y = y0;
    f.balls = [];
    let hx = x,
      hy = y0,
      hz = z,
      hr = 0.2,
      hv = new THREE.Vector3();
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i];
      y += r;
      const mesh = new THREE.Mesh(BALL_GEO, mat);
      mesh.scale.setScalar(r);
      const ox = lean * i * 0.08; // lopsided built snowmen
      mesh.position.set(x + ox, y, z);
      this.group.add(mesh);
      const stay = i < keep;
      // upper balls are hit later and lighter: they go further
      const vv = stay ? 0 : v * (0.55 + i * 0.25);
      const side = (Math.random() - 0.5) * vv * 0.35;
      const bv = stay ? new THREE.Vector3() : new THREE.Vector3(dx * vv - dz * side, 0.6 + vv * 0.12 + i * 0.4, dz * vv + dx * side);
      f.balls.push({ mesh, r, p: mesh.position, v: bv, rest: stay, stand: stay });
      hx = x + ox;
      hy = y;
      hz = z;
      hr = r;
      hv = bv;
      y += r * 0.85;
    }
    const extra = (geo: THREE.BufferGeometry, m: THREE.Material, oy: number, ox: number, vy: number): void => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(hx + ox, hy + oy, hz);
      this.group.add(mesh);
      const vv = hv.clone();
      vv.x += (Math.random() - 0.5) * 1.2;
      vv.z += (Math.random() - 0.5) * 1.2;
      vv.y += vy;
      f.balls!.push({ mesh, r: 0.09, p: mesh.position, v: vv, rest: false, extra: true });
    };
    if (hat !== false) {
      const m = typeof hat === "number" ? new THREE.MeshLambertMaterial({ color: hat }) : HAT_MAT;
      extra(HAT_GEO, m, hr + 0.08, 0, 1.2);
    }
    if (carrot) extra(CARROT_GEO, CARROT_MAT, 0, hr * 0.6, 0.6);
  }

  /**
   * (knock) Finish what a first hit started: a beheaded snowman's body falls apart, a bent sign snaps off and falls.
   * Works for knockable ids and spawnSnowman() handles. False if there is nothing left standing.
   */
  collapse(id: number, dx: number, dz: number, speed: number): boolean {
    const f = this.flying.find((q) => q.id === id && !q.taken);
    if (!f) return false;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    speed = Math.max(0, Math.min(40, speed || 0));
    if (f.mode === "debris" && f.balls) {
      let any = false;
      f.balls.forEach((b, i) => {
        if (!b.stand) return;
        b.stand = false;
        const vv = speed * 0.8 * (0.55 + i * 0.25);
        const side = (Math.random() - 0.5) * vv * 0.35;
        b.v.set(dx * vv - dz * side, 0.6 + vv * 0.12 + i * 0.4, dz * vv + dx * side);
        b.rest = false;
        any = true;
      });
      if (!any) return false;
      f.rest = false;
      f.age = Math.min(f.age, 1);
      this.puffs.spawn(f.balls[0].p.x, f.balls[0].p.z, Math.min(1.5, 0.6 + speed * 0.06), dx, dz);
    } else if (f.mode === "lean" && f.kind !== "lamp") {
      f.mode = "pivot";
      f.angMax = Math.PI / 2 - Math.atan2(this.world.heightAt(f.x + f.dx * f.h * 0.9, f.z + f.dz * f.h * 0.9) - f.y, f.h * 0.9);
      f.angV = Math.max(f.angV, 1);
      f.rest = false;
    } else return false;
    for (const l of this.knockListeners) l(id, f.kind, dx, dz, speed, "collapse");
    return true;
  }

  /** (knock) Knocked props that still stand in part (beheaded snowmen, bent posts) within r of (x, z). */
  partial(x: number, z: number, r: number, out: Knockable[] = []): Knockable[] {
    out.length = 0;
    const list = propsRegistry.current?.knockables();
    if (!list) return out;
    for (const f of this.flying) {
      if (f.id < 0 || f.taken) continue;
      const half = f.mode === "debris" ? !!f.balls?.some((b) => b.stand) : f.mode === "lean" && f.kind !== "lamp";
      if (!half) continue;
      const k = list[f.id];
      if (k && knockDist(k, x, z) < r) out.push(k);
    }
    return out;
  }

  /** (knock) What is left of a knocked prop: "up" (standing), "headless" snowman, "bent" post, "down". */
  stateOf(id: number): "up" | "headless" | "bent" | "down" {
    const f = this.flying.find((q) => q.id === id);
    if (!f) return id >= 0 && propsRegistry.current?.knockedDown(id) ? "down" : "up";
    if (f.mode === "debris" && f.balls?.some((b) => b.stand)) return "headless";
    if (f.mode === "lean" && f.kind !== "lamp") return "bent";
    return "down";
  }

  /**
   * (knock) A built snowman (src/snowman) goes over: its own figure is hidden by the caller, these lumps take over.
   * handle < 0 (not a knockable id). radii bottom-up; keep = how many stay standing (1 = beheaded only… 0 = all).
   */
  spawnSnowman(
    handle: number,
    x: number,
    y: number,
    z: number,
    radii: number[],
    dx: number,
    dz: number,
    speed: number,
    keep: number,
    hat: boolean | number,
    carrot: boolean,
    lean = 0,
  ): void {
    const old = this.flying.findIndex((q) => q.id === handle);
    if (old >= 0) this.remove(old);
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const root = new THREE.Group();
    root.visible = false;
    root.position.set(x, y, z);
    this.group.add(root);
    const f = this.blank({ id: handle, kind: "snowman", x, y, z, r: radii[0] ?? 0.4, hw: 0, yaw: 0 }, root, "debris");
    this.makeBalls(f, x, y, z, radii, dx, dz, Math.min(40, speed) * KNOCK_SPEC.snowman.fly, keep, SNOW_MAT, hat, carrot, lean);
    this.puffs.spawn(x, z, Math.min(1.5, 0.5 + speed * 0.06), dx, dz);
    this.flying.push(f);
  }

  /** Per frame: animate, settle, and put props back when far away / too many. */
  update(dt: number, px: number, pz: number): void {
    const props = propsRegistry.current;
    if (!props || !(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    this.puffs.update(dt);
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.age += dt;
      f.landT -= dt;
      const far = Math.hypot(f.x - px, f.z - pz) > 160;
      if ((!f.taken && ((f.age > 45 && far) || f.age > 600)) || (this.flying.length > 60 && i === 0)) {
        this.remove(i);
        props.restoreKnockable(f.id);
        continue;
      }
      if (f.rest) continue;
      if (far && f.age > 3) {
        // nobody sees it: stop simulating where it is
        f.rest = true;
        continue;
      }
      if (f.mode === "body") this.stepBody(f, dt);
      else if (f.mode === "pivot") this.stepPivot(f, dt);
      else if (f.mode === "lean") this.stepLean(f, dt);
      else this.stepBalls(f, dt);
    }
  }

  private land(f: Flying, x: number, y: number, z: number, amount: number): void {
    if (f.landT > 0) return;
    f.landT = 0.25;
    this.onLand?.(f.kind, x, y, z);
    if (!this.world.isOnRoad(x, z)) this.puffs.spawn(x, z, amount);
  }

  // ---------------------------------------------------------------- rod about the base (signs, heaters)

  private stepPivot(f: Flying, dt: number): void {
    // uniform rod pivoting about its foot: alpha = 3g / 2H * sin(theta); a little hinge friction
    f.angV += ((3 * G) / (2 * f.h)) * Math.sin(Math.max(0.02, f.ang)) * dt;
    f.angV *= Math.exp(-0.4 * dt);
    f.ang += f.angV * dt;
    if (f.ang >= f.angMax) {
      f.ang = f.angMax;
      // tip velocity on impact; a stiff post bounces a little off frozen ground, then lies still
      const tipV = f.angV * f.h;
      if (tipV > 2.5) {
        this.land(f, f.x + f.dx * f.h * 0.8, f.y, f.z + f.dz * f.h * 0.8, Math.min(1.2, tipV * 0.1));
        f.angV = -f.angV * 0.18;
      } else {
        f.angV = 0;
        f.rest = true;
      }
    }
    f.root.quaternion.setFromAxisAngle(f.axis, f.ang);
  }

  // ---------------------------------------------------------------- bent lamp post

  private stepLean(f: Flying, dt: number): void {
    // damped spring onto the bent angle (plastic deformation: it doesn't spring back up)
    const k = 40,
      c = 9;
    f.angV += (k * (f.angMax - f.ang) - c * f.angV) * dt;
    f.ang = Math.max(0, f.ang + f.angV * dt);
    if (f.age > 0.4 && Math.abs(f.angV) < 0.02 && Math.abs(f.ang - f.angMax) < 0.01) {
      f.ang = f.angMax;
      f.rest = true;
    }
    f.root.quaternion.setFromAxisAngle(f.axis, f.ang);
  }

  // ---------------------------------------------------------------- rigid boxes

  private stepBody(f: Flying, dt: number): void {
    const q = f.root.quaternion;
    let t = dt;
    let touching = false;
    while (t > 1e-6) {
      const h = Math.min(SUB, t);
      t -= h;
      f.v.y -= G * h;
      f.x += f.v.x * h;
      f.y += f.v.y * h;
      f.z += f.v.z * h;
      // q += 0.5 * (0, w) * q * h
      Q.set(f.w.x * h * 0.5, f.w.y * h * 0.5, f.w.z * h * 0.5, 0).multiply(q);
      q.set(q.x + Q.x, q.y + Q.y, q.z + Q.z, q.w + Q.w).normalize();
      // contact: the box corners below the terrain
      let n = 0,
        maxPen = 0;
      C.set(0, 0, 0);
      for (let c = 0; c < 8; c++) {
        T1.set(c & 1 ? f.he.x : -f.he.x, c & 2 ? f.he.y : -f.he.y, c & 4 ? f.he.z : -f.he.z).applyQuaternion(q);
        const wx = f.x + T1.x,
          wy = f.y + T1.y,
          wz = f.z + T1.z;
        const pen = this.world.heightAt(wx, wz) - wy;
        if (pen > -0.005) {
          C.add(T1);
          n++;
          if (pen > maxPen) maxPen = pen;
        }
      }
      if (!n) continue;
      touching = true;
      R.copy(C).multiplyScalar(1 / n); // contact point relative to the centre of mass
      this.world.normalAt(f.x, f.z, N);
      // push out of the ground along the normal
      f.x += N.x * maxPen;
      f.y += N.y * maxPen;
      f.z += N.z * maxPen;
      // relative velocity at the contact
      VR.crossVectors(f.w, R).add(f.v);
      const vn = VR.dot(N);
      if (vn >= 0) continue;
      const road = this.world.isOnRoad(f.x, f.z);
      const e = vn < -1.5 ? (road ? 0.3 : 0.12) : 0;
      const mu = road ? 0.55 : 0.4;
      // normal impulse
      T1.crossVectors(R, N);
      applyInvI(f, T1);
      T2.crossVectors(T1, R);
      const jn = (-(1 + e) * vn) / (1 + N.dot(T2));
      f.v.addScaledVector(N, jn);
      T1.crossVectors(R, N).multiplyScalar(jn);
      f.w.add(applyInvI(f, T1));
      if (vn < -2) this.land(f, f.x + R.x, f.y + R.y, f.z + R.z, Math.min(1.3, -vn * 0.15));
      // friction impulse (Coulomb, clamped)
      VR.crossVectors(f.w, R).add(f.v);
      VR.addScaledVector(N, -VR.dot(N));
      const vt = VR.length();
      if (vt > 1e-5) {
        VR.multiplyScalar(1 / vt); // tangent
        T1.crossVectors(R, VR);
        applyInvI(f, T1);
        T2.crossVectors(T1, R);
        const jt = Math.min(vt / (1 + VR.dot(T2)), mu * jn);
        f.v.addScaledVector(VR, -jt);
        T1.crossVectors(R, VR).multiplyScalar(-jt);
        f.w.add(applyInvI(f, T1));
      }
    }
    if (touching) {
      // snow soaks up rocking and spinning
      const d = Math.exp(-1.8 * dt);
      f.w.multiplyScalar(d);
      if (f.v.lengthSq() < 0.05 && f.w.lengthSq() < 0.08) f.sleepT += dt;
      else f.sleepT = 0;
      if (f.sleepT > 0.4) {
        f.rest = true;
        f.v.set(0, 0, 0);
        f.w.set(0, 0, 0);
      }
    }
    if (f.age > 12) f.rest = true;
    f.root.position.set(f.x, f.y, f.z);
  }

  // ---------------------------------------------------------------- snowman snowballs

  private stepBalls(f: Flying, dt: number): void {
    let moving = false;
    for (const b of f.balls!) {
      if (b.rest) continue;
      moving = true;
      b.v.y -= G * dt;
      b.p.addScaledVector(b.v, dt);
      const g = this.world.heightAt(b.p.x, b.p.z) + b.r * 0.85; // packed snow sinks in a little
      if (b.p.y <= g) {
        b.p.y = g;
        if (b.v.y < -3) {
          // snow on snow: almost no bounce, it slumps a bit instead
          b.v.y *= -0.08;
          if (!b.extra) b.mesh.scale.y = Math.max(b.r * 0.7, b.mesh.scale.y * 0.88); // (knock) hats / carrots don't squash
          this.land(f, b.p.x, b.p.y, b.p.z, Math.min(1, b.r * 2));
        } else b.v.y = 0;
        // roll: downhill pull minus rolling resistance (heavy in snow: it ploughs)
        this.world.normalAt(b.p.x, b.p.z, N);
        b.v.x += N.x * G * dt * 0.7;
        b.v.z += N.z * G * dt * 0.7;
        const sp = Math.hypot(b.v.x, b.v.z);
        const ns = Math.max(0, sp - (2.2 + sp * 0.6) * dt);
        if (sp > 1e-5) {
          b.v.x *= ns / sp;
          b.v.z *= ns / sp;
          // rolling without slipping
          T1.set(b.v.z, 0, -b.v.x).normalize();
          Q.setFromAxisAngle(T1, (ns * dt) / b.r);
          b.mesh.quaternion.premultiply(Q);
        }
        if (ns < 0.12 && Math.hypot(N.x, N.z) < 0.35) b.rest = true;
      }
    }
    if (f.age > 10) for (const b of f.balls!) b.rest = true;
    if (!moving) {
      f.rest = true;
      const b = f.balls![0];
      f.x = b.p.x;
      f.z = b.p.z;
    }
  }

  /** How many props are knocked over right now (debug / tests). */
  get knockedCount(): number {
    return this.flying.length;
  }

  /** Debug / tests: state of the knocked props. */
  debugList(): { id: number; kind: KnockKind; mode: Mode; x: number; y: number; z: number; ground: number; rest: boolean; ang: number }[] {
    return this.flying.map((f) => ({
      id: f.id,
      kind: f.kind,
      mode: f.mode,
      x: f.x,
      y: f.y,
      z: f.z,
      ground: this.world.heightAt(f.x, f.z),
      rest: f.rest,
      ang: f.ang,
    }));
  }
}

/** Distance from (x, z) to the edge of a knockable (negative = inside). */
export function knockDist(k: Knockable, x: number, z: number): number {
  const rx = x - k.x,
    rz = z - k.z;
  if (k.hw <= 0) return Math.hypot(rx, rz) - k.r;
  const c = Math.cos(k.yaw),
    s = Math.sin(k.yaw);
  const lx = rx * c - rz * s; // along the local x axis (c, -s)
  const lz = rx * s + rz * c;
  const ox = Math.max(0, Math.abs(lx) - k.hw);
  return Math.hypot(ox, lz) - k.r;
}
