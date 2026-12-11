/**
 * People riding the lifts. The world module animates the carriers (chairs, T-bars, platters) as
 * InstancedMeshes; we read their instance matrices each frame and seat riders on the ones going up.
 * If the carriers can't be found (world internals changed), riders are simply not drawn.
 */
import { npcLiftClosedAt } from "../weather/runtime";
import * as THREE from "three";
import type { World } from "../types";
import { idlePose, seatedPose, skiPose } from "./anim";
import { lodFor, slopeLife, unseen, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, HIP_H, type Look } from "./rig";
import { hash01, Rng } from "./rng";
import { chairSeatOffset, LiftBoarding, type QueueSource } from "./boarding";

type CarrierKind = "chair" | "gondola" | "tbar" | "platter";
interface CarrierSet {
  mesh: THREE.InstancedMesh;
  kind: CarrierKind;
  load: Int8Array;
  last: Float32Array;
  /** who boarded this carrier from the queue, so they are the ones seated and the ones who get off at the top */
  own: (Look[] | null)[];
}

interface Dismount {
  x: number;
  y: number;
  z: number;
  fx: number;
  fz: number;
  side: number;
  rx: number;
  rz: number;
  t: number;
  look: Look;
  seed: number;
}
/** Riders are drawn out to this range, so they may only appear / vanish beyond it or off-screen. */
const FAR = 420;
const LOOKS = 48;
const m = new THREE.Matrix4();
const p = new THREE.Vector3();
const q = new THREE.Quaternion();
const sc = new THREE.Vector3();
const fwd = new THREE.Vector3();
const seat = new THREE.Vector3();

export class LiftRiders {
  private sets: CarrierSet[] = [];
  private looks: Look[] = [];
  private pose = newPose();
  private off: Dismount[] = [];
  private primed = false;
  private boarding: LiftBoarding | null = null;
  drawn = 0;

  constructor(
    scene: THREE.Scene,
    private world: World,
    seed: number,
    queue?: QueueSource,
  ) {
    if (queue) this.boarding = new LiftBoarding(world, queue);
    const r = new Rng(seed);
    for (let i = 0; i < LOOKS; i++) {
      const l = makeLook(r, r.chance(0.15) ? "kid" : "ski");
      if (l.scale < 0.8) l.hatType = 1;
      this.looks.push(l);
    }
    const lifts = scene.getObjectByName("lifts");
    lifts?.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (!im.isInstancedMesh || im.instanceMatrix.usage !== THREE.DynamicDrawUsage) return;
      im.geometry.computeBoundingBox();
      const bb = im.geometry.boundingBox!;
      const w = bb.max.x - bb.min.x;
      let kind: CarrierKind | null = null;
      if (w > 2.3 && bb.min.y > -3.2) kind = "chair";
      else if (w > 1.6 && bb.min.y < -3.4) kind = "gondola";
      else if (w > 0.8 && w < 1.3) kind = "tbar";
      else if (w < 0.6) kind = "platter";
      if (kind)
        this.sets.push({
          mesh: im,
          kind,
          load: new Int8Array(im.count).fill(-1),
          last: new Float32Array(im.count * 7),
          own: new Array<Look[] | null>(im.count).fill(null),
        });
    });
  }

  get boardingDrawn(): number {
    return this.boarding?.drawn ?? 0;
  }

  get boardedCount(): number {
    return this.boarding?.boarded ?? 0;
  }

  get carrierSets(): number {
    return this.sets.length;
  }

  render(c: Ctx): void {
    this.drawn = 0;
    this.boarding?.render(c);
    const life = slopeLife(c.hour);
    const pose = this.pose;
    const arr = (s: CarrierSet) => s.mesh.instanceMatrix.array as Float32Array;
    for (const set of this.sets) {
      if (set.kind === "gondola") continue;
      const a = arr(set);
      const n = set.mesh.count;
      const up = set.mesh.userData.up as Uint8Array | undefined;
      for (let i = 0; i < n; i++) {
        const x = a[i * 16 + 12],
          y = a[i * 16 + 13],
          z = a[i * 16 + 14];
        fwd.set(a[i * 16 + 8], 0, a[i * 16 + 10]).normalize();
        const goingUp = up ? up[i] === 1 : this.world.heightAt(x + fwd.x * 6, z + fwd.z * 6) - this.world.heightAt(x - fwd.x * 6, z - fwd.z * 6) > 0.2;
        if (!goingUp) {
          if (set.load[i] > 0) this.dismount(c, set, i);
          set.load[i] = -1;
          set.own[i] = null;
          continue;
        }
        const h = hash01(i, set.kind.length, 31);
        if (set.load[i] < 0) {
          // people waiting at the boarding gate's loading point sit down on the chair that swings past them
          const boarded = set.kind === "chair" && this.boarding ? this.boarding.claim(x, y, z) : null;
          // seated while the carrier is off-screen / out of range, so nobody pops onto a chair at the bottom
          if (boarded) {
            set.load[i] = boarded.length;
            set.own[i] = boarded;
          } else if (life <= 0 || npcLiftClosedAt(x, z)) set.load[i] = 0;
          else if (this.primed && !unseen(c, x, y - 3, z, FAR + 10)) {
            this.remember(set, a, i);
            continue;
          } else if (set.kind === "chair") {
            const busy = h < (0.3 + 0.62 * life) * (0.6 + 0.4 * c.budget);
            set.load[i] = busy ? Math.min(4, 1 + Math.floor(hash01(i, 3) * (life > 0.7 ? 4.6 : 3))) : 0;
          } else set.load[i] = h > 0.45 + 0.5 * life ? 0 : set.kind === "tbar" && hash01(i, 9) < 0.6 ? 2 : 1;
        }
        this.remember(set, a, i);
        const riders = set.load[i];
        if (riders <= 0) continue;
        const dx = x - c.cam.x,
          dz = z - c.cam.z;
        if (dx * dx + dz * dz > FAR * FAR) continue;
        m.fromArray(a, i * 16);
        const yaw = Math.atan2(fwd.x, fwd.z) + Math.PI;
        if (set.kind === "chair") {
          for (let k = 0; k < riders; k++) {
            const look = set.own[i]?.[k] ?? this.looks[(i * 7 + k * 13) % LOOKS];
            const sx = chairSeatOffset(k, riders);
            seat.set(sx, -2.52, -0.02).applyMatrix4(m);
            const lod = lodFor(c, seat.x, seat.y - 1, seat.z, FAR);
            if (lod < 0) continue;
            seatedPose(pose, c.time, i * 3.1 + k, true);
            pose.crouch = 0;
            c.batch.add(seat.x, seat.y - HIP_H * look.scale + 0.06, seat.z, yaw, pose, look, lod);
            this.drawn++;
          }
        } else {
          m.decompose(p, q, sc);
          for (let k = 0; k < riders; k++) {
            const look = this.looks[(i * 5 + k * 11) % LOOKS];
            const lat = riders === 2 ? (k ? 0.38 : -0.38) : 0;
            seat.set(lat, -3.25, 0).applyMatrix4(m);
            const gx = seat.x + fwd.x * 0.25,
              gz = seat.z + fwd.z * 0.25;
            const gy = this.world.heightAt(gx, gz);
            const lod = lodFor(c, gx, gy, gz, FAR);
            if (lod < 0) continue;
            const slope = Math.atan2(this.world.heightAt(x + fwd.x * 6, z + fwd.z * 6) - this.world.heightAt(x - fwd.x * 6, z - fwd.z * 6), 12);
            skiPose(pose, 0, 0.1, 0, slope, c.time, i + k);
            pose.rootPitch = 0.14;
            pose.torsoPitch = 0.05;
            pose.shL = 2.5;
            pose.elbowL = 0.4;
            pose.armOutL = -0.1;
            pose.poleL = 0;
            c.batch.add(gx, gy, gz, yaw, pose, look, lod);
            this.drawn++;
          }
        }
      }
    }
    this.renderDismounts(c);
    this.drawn += this.boarding?.drawn ?? 0;
    this.primed = true;
  }

  private remember(set: CarrierSet, a: Float32Array, i: number): void {
    const L = set.last,
      o = i * 7;
    L[o] = a[i * 16 + 12];
    L[o + 1] = a[i * 16 + 13];
    L[o + 2] = a[i * 16 + 14];
    L[o + 3] = fwd.x;
    L[o + 4] = fwd.z;
    const rl = Math.hypot(a[i * 16], a[i * 16 + 2]) || 1;
    L[o + 5] = a[i * 16] / rl;
    L[o + 6] = a[i * 16 + 2] / rl;
  }

  private dismount(c: Ctx, set: CarrierSet, i: number): void {
    const L = set.last,
      o = i * 7;
    const x = L[o],
      y = L[o + 1],
      z = L[o + 2];
    if (x === 0 && z === 0) return;
    if (unseen(c, x, y - 3, z, FAR + 10)) return;
    const riders = set.load[i];
    for (let k = 0; k < riders; k++) {
      const chair = set.kind === "chair";
      const look = (chair ? set.own[i]?.[k] : null) ?? this.looks[chair ? (i * 7 + k * 13) % LOOKS : (i * 5 + k * 11) % LOOKS];
      const lat = chair ? chairSeatOffset(k, riders) : riders === 2 ? (k ? 0.38 : -0.38) : 0;
      const gx = x + L[o + 5] * lat,
        gz = z + L[o + 6] * lat;
      this.off.push({
        x: gx,
        y: chair ? y - 2.52 - HIP_H * look.scale + 0.06 : this.world.heightAt(gx, gz),
        z: gz,
        fx: L[o + 3],
        fz: L[o + 4],
        rx: L[o + 5],
        rz: L[o + 6],
        side: lat * 0.5 + (hash01(i, k, 77) - 0.5) * 0.4,
        t: 0,
        look,
        seed: i * 3.1 + k,
      });
    }
  }

  private renderDismounts(c: Ctx): void {
    const pose = this.pose;
    const dt = Math.min(0.1, Math.max(0, c.dt));
    for (let j = this.off.length - 1; j >= 0; j--) {
      const d = this.off[j];
      d.t += dt;
      const v = Math.max(0, 3.2 - d.t * 0.55);
      d.x += (d.fx * v + d.rx * d.side * Math.min(1, v)) * dt;
      d.z += (d.fz * v + d.rz * d.side * Math.min(1, v)) * dt;
      const gy = this.world.heightAt(d.x, d.z);
      d.y = d.t < 1 && d.y > gy ? d.y + (gy - d.y) * Math.min(1, dt * 6) : gy;
      if (d.t > 2 && unseen(c, d.x, d.y, d.z, FAR)) {
        this.off[j] = this.off[this.off.length - 1];
        this.off.pop();
        continue;
      }
      const lod = lodFor(c, d.x, d.y, d.z, FAR);
      if (lod < 0) continue;
      const yaw = Math.atan2(d.fx, d.fz) + Math.PI;
      if (v > 0) skiPose(pose, 0, 0.1, 0, 0, c.time, d.seed);
      else {
        idlePose(pose, c.time, 5, d.seed);
        pose.skis = 1;
      }
      c.batch.add(d.x, d.y, d.z, yaw, pose, d.look, lod);
      this.drawn++;
    }
  }
}
