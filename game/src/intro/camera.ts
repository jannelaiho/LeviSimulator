// Camera and motion helpers for the intro shots.
import * as THREE from "three";
import type { Pt, World } from "../types";

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  t = clamp01(t);
  return t * t * (3 - 2 * t);
};
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeIn = (t: number) => Math.pow(clamp01(t), 3);
export const easeInOut = (t: number) => {
  t = clamp01(t);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};

const _v = new THREE.Vector3();

/** Place camera at `pos`, aim at `target`, set fov; keeps the camera clear of the terrain. */
export function lookFrom(world: World, cam: THREE.PerspectiveCamera, pos: THREE.Vector3, target: THREE.Vector3, fov = 50, roll = 0, minClear = 0.6): void {
  const g = world.heightAt(pos.x, pos.z) + minClear;
  cam.position.set(pos.x, Math.max(pos.y, g), pos.z);
  cam.up.set(0, 1, 0);
  cam.lookAt(target);
  if (roll) cam.rotateZ(roll);
  if (cam.fov !== fov) {
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }
}

/** Chase cam: behind an object moving along `heading` (radians, 0 = +z). */
export function chasePos(out: THREE.Vector3, target: THREE.Vector3, heading: number, back: number, up: number, side = 0): THREE.Vector3 {
  const fx = Math.sin(heading),
    fz = Math.cos(heading);
  return out.set(target.x - fx * back + fz * side, target.y + up, target.z - fz * back - fx * side);
}

/** Orbit position around a centre. angle 0 = +z side. */
export function orbitPos(out: THREE.Vector3, c: THREE.Vector3, radius: number, height: number, angle: number): THREE.Vector3 {
  return out.set(c.x + Math.sin(angle) * radius, c.y + height, c.z + Math.cos(angle) * radius);
}

/** Polyline on the ground (x,z) with arc-length parametrisation; y sampled from terrain on demand. */
export class GroundPath {
  readonly pts: THREE.Vector2[];
  readonly cum: number[] = [0];
  readonly length: number;
  constructor(points: Pt[]) {
    this.pts = points.map(([x, z]) => new THREE.Vector2(x, z));
    for (let i = 1; i < this.pts.length; i++) this.cum.push(this.cum[i - 1] + this.pts[i].distanceTo(this.pts[i - 1]));
    this.length = this.cum[this.cum.length - 1];
  }
  /** Position (x,z) and heading at arc length s (clamped). */
  at(s: number, out: THREE.Vector2): number {
    s = Math.min(this.length, Math.max(0, s));
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const a = this.pts[i - 1],
      b = this.pts[i];
    const seg = this.cum[i] - this.cum[i - 1] || 1;
    const u = (s - this.cum[i - 1]) / seg;
    out.set(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
    return Math.atan2(b.x - a.x, b.y - a.y);
  }
  /** Smoothed heading (average over a window) to avoid snapping at polyline corners. */
  heading(s: number, win = 6): number {
    const a = new THREE.Vector2(),
      b = new THREE.Vector2();
    this.at(s - win, a);
    this.at(s + win, b);
    return Math.atan2(b.x - a.x, b.y - a.y);
  }
  /** Sub-path starting at the vertex closest to `from` and ending at the vertex closest to `to`. */
  static slice(points: Pt[], from: Pt, to: Pt): Pt[] {
    const near = (p: Pt) => {
      let bi = 0,
        bd = Infinity;
      points.forEach((q, i) => {
        const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      return bi;
    };
    const i = near(from),
      j = near(to);
    return i <= j ? points.slice(i, j + 1) : points.slice(j, i + 1).reverse();
  }
}

/** Place a ground vehicle/creature at (x,z) with heading; pitch it to the terrain slope. */
export function placeOnGround(world: World, obj: THREE.Object3D, x: number, z: number, heading: number, len = 4): void {
  const fx = Math.sin(heading),
    fz = Math.cos(heading);
  const yf = world.heightAt(x + fx * len * 0.5, z + fz * len * 0.5);
  const yb = world.heightAt(x - fx * len * 0.5, z - fz * len * 0.5);
  obj.position.set(x, (yf + yb) / 2, z);
  obj.rotation.set(0, 0, 0);
  obj.rotation.order = "YXZ";
  obj.rotation.y = heading;
  obj.rotation.x = -Math.atan2(yf - yb, len);
}

/** Catmull-Rom through 3D keypoints, u in [0,1]. */
export function spline(points: THREE.Vector3[]): (u: number, out: THREE.Vector3) => THREE.Vector3 {
  const c = new THREE.CatmullRomCurve3(points, false, "centripetal");
  return (u, out) => out.copy(c.getPoint(clamp01(u)));
}

export function ground(world: World, x: number, z: number, up = 0): THREE.Vector3 {
  return new THREE.Vector3(x, world.heightAt(x, z) + up, z);
}

export { _v as tmpVec };
