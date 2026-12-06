/**
 * Throw preview: while a throwable (snowball, bottle, …) is in hand, a dotted arc shows where it would fly
 * and a ring marks where it lands. Uses the same launch (throwVelocity) and the same integrator (implicit
 * quadratic drag + gravity, fixed sub-steps) as the real projectile in src/player/weaponView.ts.
 */
import * as THREE from "three";
import type { WeaponId } from "../combat/weapons";
import type { World } from "../types";
import { LOOT_THROW_DRAG, LOOT_THROW_SPEED } from "../loot/defs"; // (loot)

export const PROJ_G = 9.81;
export const THROW_DRAG: Partial<Record<WeaponId, number>> = { snowball: 0.012, bottle: 0.009, ...LOOT_THROW_DRAG }; // (loot)
export const throwSpeed = (w: WeaponId): number => (w === "snowball" ? 17 : ((LOOT_THROW_SPEED as Partial<Record<WeaponId, number>>)[w] ?? 14)); // (loot) pebbles fly fast

/** Launch velocity for a throw of `w` from `from` facing `yaw`, aimed at `target` (aim assist) if any. */
export function throwVelocity(w: WeaponId, from: THREE.Vector3, yaw: number, target: THREE.Vector3 | null, out: THREE.Vector3): THREE.Vector3 {
  const speed = throwSpeed(w);
  const k = THROW_DRAG[w] ?? 0.01;
  if (target) {
    const dx = target.x - from.x,
      dz = target.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    // flight time with drag slowing the horizontal speed: d = ln(1 + k v t) / k
    const t = Math.max(0.15, (Math.exp(k * d) - 1) / (k * speed));
    return out.set((dx / d) * speed, (target.y - from.y + 0.5 * PROJ_G * t * t) / t, (dz / d) * speed);
  }
  return out.set(-Math.sin(yaw) * speed, 3.2, -Math.cos(yaw) * speed);
}

const DOTS = 48;
const H = 1 / 120;
const P = new THREE.Vector3();
const V = new THREE.Vector3();
const C = new THREE.Vector3();

export class ThrowArc {
  private dots: THREE.InstancedMesh;
  private ring: THREE.Mesh;
  private group = new THREE.Group();

  constructor(
    scene: THREE.Scene,
    private world: World,
  ) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false });
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 6, 4), mat, DOTS);
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 5;
    const rm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 24).rotateX(-Math.PI / 2), rm);
    this.ring.renderOrder = 5;
    this.group.add(this.dots, this.ring);
    this.group.visible = false;
    scene.add(this.group);
  }

  hide(): void {
    this.group.visible = false;
  }

  /** Show the arc for a throw of `w` from `from` (facing yaw, aim-assist target or null). */
  show(w: WeaponId, from: THREE.Vector3, yaw: number, target: THREE.Vector3 | null, time: number): void {
    throwVelocity(w, from, yaw, target, V);
    const k = THROW_DRAG[w] ?? 0.01;
    P.copy(from);
    const m = new THREE.Matrix4();
    let n = 0,
      t = 0,
      landed = false;
    // a dot every ~0.06 s of flight, marching slowly along the arc so it reads as a path
    const spacing = 0.06,
      offset = (time * 0.12) % spacing;
    let next = offset;
    while (t < 4 && n < DOTS) {
      const sp = V.length();
      V.multiplyScalar(1 / (1 + k * sp * H));
      V.y -= PROJ_G * H;
      P.addScaledVector(V, H);
      t += H;
      const g = this.world.heightAt(P.x, P.z);
      C.set(P.x, 0, P.z);
      if (P.y <= g || (P.y < g + 8 && this.world.collide(C, 0.08))) {
        landed = true;
        this.ring.position.set(P.x, Math.max(P.y, g) + 0.04, P.z);
        break;
      }
      if (t >= next) {
        next += spacing;
        const s = 1 - (n / DOTS) * 0.4;
        m.makeScale(s, s, s).setPosition(P);
        this.dots.setMatrixAt(n++, m);
      }
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
    this.ring.visible = landed;
    this.group.visible = true;
  }
}
