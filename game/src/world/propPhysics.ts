/**
 * Knock-over physics for street furniture (benches, bins, snowmen, signs, ski racks, fences, lamps...).
 * Props.detachKnockable() hides the static merged copy and hands us its geometry; we fling / topple a
 * dynamic copy, leave it lying in the snow for a while and put the original back once nobody is looking
 * (far away, or too many knocked over at once).
 */
import * as THREE from "three";
import type { World } from "../types";
import { propsRegistry, type Knockable, type KnockKind } from "./props";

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

interface Flying {
  id: number;
  kind: KnockKind;
  root: THREE.Group;
  /** pivot (tall props topple about their base) */
  tall: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** topple: angle about axis, angular speed */
  ang: number;
  angV: number;
  axis: THREE.Vector3;
  /** tumble (flying props) */
  spin: THREE.Vector3;
  rest: boolean;
  age: number;
  squash: number;
  /** carried off (a sign ripped off its pole, src/player/crime.ts): hidden, stays down until giveBack() */
  taken?: boolean;
}

const CELL = 16;
const Q = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const E = new THREE.Euler();

/** The live PropPhysics (src/drive/impacts.ts owns it), for glue that only needs takeAway / giveBack. */
export const propPhysicsRegistry: { current: PropPhysics | null } = { current: null };

export class PropPhysics {
  readonly group = new THREE.Group();
  private grid = new Map<number, number[]>();
  private list: readonly Knockable[] = [];
  private flying: Flying[] = [];
  private built = false;
  /** a knocked prop hit the ground (sound hook) */
  onLand: ((kind: KnockKind, x: number, y: number, z: number) => void) | null = null;

  constructor(scene: THREE.Scene, private world: World) {
    this.group.name = "knocked-props";
    scene.add(this.group);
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
    this.flying.push({
      id, kind: k.kind, root, tall: KNOCK_SPEC[k.kind].tall, x: k.x, y: k.y, z: k.z, vx: 0, vy: 0, vz: 0, ang: 0, angV: 0,
      axis: new THREE.Vector3(1, 0, 0), spin: new THREE.Vector3(), rest: true, age: 0, squash: 1, taken: true,
    });
    return true;
  }

  /** Put a carried-off prop back up where it stood (its spot respawned). */
  giveBack(id: number): void {
    const i = this.flying.findIndex((q) => q.id === id && q.taken);
    if (i < 0) return;
    const f = this.flying[i];
    this.group.remove(f.root);
    for (const c of f.root.children) (c as THREE.Mesh).geometry.dispose();
    propsRegistry.current?.restoreKnockable(id);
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
      const x0 = Math.floor((k.x - reach) / CELL), x1 = Math.floor((k.x + reach) / CELL);
      const z0 = Math.floor((k.z - reach) / CELL), z1 = Math.floor((k.z + reach) / CELL);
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
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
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

  /**
   * Knock a prop over, pushed along (dx, dz) (unit) at `speed` m/s. Returns false if it is already down.
   */
  knock(k: Knockable, dx: number, dz: number, speed: number): boolean {
    const props = propsRegistry.current;
    if (!props) return false;
    const got = props.detachKnockable(k.id);
    if (!got) return false;
    const root = new THREE.Group();
    for (const p of got.parts) {
      const m = new THREE.Mesh(p.geo, p.mat);
      m.castShadow = false;
      root.add(m);
    }
    root.position.set(k.x, k.y, k.z);
    this.group.add(root);
    const sp = KNOCK_SPEC[k.kind];
    const f: Flying = {
      id: k.id, kind: k.kind, root, tall: sp.tall, x: k.x, y: k.y, z: k.z, vx: 0, vy: 0, vz: 0, ang: 0, angV: 0,
      axis: new THREE.Vector3(dz, 0, -dx).normalize(), spin: new THREE.Vector3(), rest: false, age: 0, squash: 1,
    };
    if (sp.tall) {
      // topple about the base, away from the hit; the base gets kicked forward a little
      f.angV = 0.8 + speed * 0.12;
      f.vx = dx * speed * 0.25;
      f.vz = dz * speed * 0.25;
    } else {
      const v = speed * sp.fly;
      f.vx = dx * v + (Math.random() - 0.5) * v * 0.3;
      f.vz = dz * v + (Math.random() - 0.5) * v * 0.3;
      f.vy = Math.min(9, 1.5 + v * 0.45);
      f.spin.set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2).normalize().multiplyScalar(4 + v * 0.6);
      f.y += 0.05;
    }
    this.flying.push(f);
    return true;
  }

  /** Per frame: animate, settle, and put props back when far away / too many. */
  update(dt: number, px: number, pz: number): void {
    const props = propsRegistry.current;
    if (!props || dt <= 0) return;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.age += dt;
      const far = Math.hypot(f.x - px, f.z - pz) > 160;
      if ((!f.taken && ((f.age > 45 && far) || f.age > 600)) || (this.flying.length > 60 && i === 0)) {
        this.group.remove(f.root);
        for (const c of f.root.children) (c as THREE.Mesh).geometry.dispose();
        props.restoreKnockable(f.id);
        this.flying.splice(i, 1);
        continue;
      }
      if (f.rest) continue;
      const g = this.world.heightAt(f.x, f.z);
      if (f.tall) {
        // angular acceleration like a falling rod; slide the base
        f.angV += (6 + Math.sin(f.ang) * 9) * dt;
        f.ang = Math.min(Math.PI / 2 - 0.04, f.ang + f.angV * dt);
        const k = Math.exp(-3 * dt);
        f.vx *= k;
        f.vz *= k;
        f.x += f.vx * dt;
        f.z += f.vz * dt;
        f.y = g;
        f.root.position.set(f.x, f.y, f.z);
        f.root.quaternion.setFromAxisAngle(f.axis, f.ang);
        if (f.ang >= Math.PI / 2 - 0.05) {
          f.rest = true;
          this.onLand?.(f.kind, f.x, f.y, f.z);
        }
        continue;
      }
      f.vy -= 15 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      Q.setFromEuler(E.set(f.spin.x * dt, f.spin.y * dt, f.spin.z * dt));
      f.root.quaternion.premultiply(Q);
      if (f.y <= g && f.vy < 0) {
        f.y = g;
        if (f.vy < -4) {
          f.vy *= -0.3;
          f.vx *= 0.55;
          f.vz *= 0.55;
          f.spin.multiplyScalar(0.5);
          this.onLand?.(f.kind, f.x, f.y, f.z);
        } else {
          // lie down: keep the heading, tip onto a side
          f.rest = true;
          E.setFromQuaternion(f.root.quaternion, "YXZ");
          Q2.setFromAxisAngle(UP, E.y);
          const side = Math.abs(E.z) > Math.abs(E.x) ? 2 : 0;
          const tip = side === 2 ? Math.sign(E.z || 1) * Math.PI / 2 : Math.sign(E.x || 1) * Math.PI / 2;
          Q.setFromEuler(E.set(side === 0 ? tip : 0, 0, side === 2 ? tip : 0));
          f.root.quaternion.copy(Q2).multiply(Q);
          if (f.kind === "snowman") {
            // snowmen don't lie down, they become a heap
            f.root.quaternion.copy(Q2);
            f.root.scale.set(1.35, 0.32, 1.35);
          } else if (f.kind === "bench" || f.kind === "rack") f.root.quaternion.copy(Q2).multiply(Q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
          f.y = g + (f.kind === "bench" ? 0.25 : f.kind === "bin" ? 0.25 : f.kind === "rack" ? 0.3 : 0.05);
          this.onLand?.(f.kind, f.x, f.y, f.z);
        }
      }
      f.root.position.set(f.x, f.y, f.z);
    }
  }

  /** How many props are knocked over right now (debug / tests). */
  get knockedCount(): number {
    return this.flying.length;
  }
}

/** Distance from (x, z) to the edge of a knockable (negative = inside). */
export function knockDist(k: Knockable, x: number, z: number): number {
  const rx = x - k.x, rz = z - k.z;
  if (k.hw <= 0) return Math.hypot(rx, rz) - k.r;
  const c = Math.cos(k.yaw), s = Math.sin(k.yaw);
  const lx = rx * c - rz * s; // along the local x axis (c, -s)
  const lz = rx * s + rz * c;
  const ox = Math.max(0, Math.abs(lx) - k.hw);
  return Math.hypot(ox, lz) - k.r;
}
