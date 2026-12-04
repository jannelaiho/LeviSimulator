/**
 * People riding the lifts. The world module animates the carriers (chairs, T-bars, platters) as
 * InstancedMeshes; we read their instance matrices each frame and seat riders on the ones going up.
 * If the carriers can't be found (world internals changed), riders are simply not drawn.
 */
import * as THREE from "three";
import type { World } from "../types";
import { seatedPose, skiPose } from "./anim";
import { lodFor, slopeLife, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, HIP_H, type Look } from "./rig";
import { hash01, Rng } from "./rng";

type CarrierKind = "chair" | "gondola" | "tbar" | "platter";
interface CarrierSet {
  mesh: THREE.InstancedMesh;
  kind: CarrierKind;
  /**
   * Riders per carrier, decided once when it starts up the line (-1 = not on the uphill line). Latched so
   * nobody pops in or out mid-ride when the hour's slope life or the NPC budget changes.
   */
  load: Int8Array;
}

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
  drawn = 0;

  constructor(scene: THREE.Scene, private world: World, seed: number) {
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
      if (kind) this.sets.push({ mesh: im, kind, load: new Int8Array(im.count).fill(-1) });
    });
  }

  get carrierSets(): number {
    return this.sets.length;
  }

  render(c: Ctx): void {
    this.drawn = 0;
    const life = slopeLife(c.hour);
    const pose = this.pose;
    const arr = (s: CarrierSet) => s.mesh.instanceMatrix.array as Float32Array;
    for (const set of this.sets) {
      if (set.kind === "gondola") continue; // cabins are opaque
      const a = arr(set);
      const n = set.mesh.count;
      const up = set.mesh.userData.up as Uint8Array | undefined;
      for (let i = 0; i < n; i++) {
        const x = a[i * 16 + 12], y = a[i * 16 + 13], z = a[i * 16 + 14];
        // travel direction = carrier local +z; riders only on the uphill line
        fwd.set(a[i * 16 + 8], 0, a[i * 16 + 10]).normalize();
        const goingUp = up ? up[i] === 1 : this.world.heightAt(x + fwd.x * 6, z + fwd.z * 6) - this.world.heightAt(x - fwd.x * 6, z - fwd.z * 6) > 0.2;
        if (!goingUp) {
          set.load[i] = -1;
          continue;
        }
        const h = hash01(i, set.kind.length, 31);
        if (set.load[i] < 0) {
          // boarding (or first sight): decide once for the whole ride (lifts closed: nobody new gets on)
          if (life <= 0) set.load[i] = 0;
          else if (set.kind === "chair") {
            const busy = h < (0.3 + 0.62 * life) * (0.6 + 0.4 * c.budget);
            set.load[i] = busy ? Math.min(4, 1 + Math.floor(hash01(i, 3) * (life > 0.7 ? 4.6 : 3))) : 0;
          } else set.load[i] = h > 0.45 + 0.5 * life ? 0 : set.kind === "tbar" && hash01(i, 9) < 0.6 ? 2 : 1;
        }
        const riders = set.load[i];
        if (riders <= 0) continue;
        const dx = x - c.cam.x, dz = z - c.cam.z;
        if (dx * dx + dz * dz > 420 * 420) continue;
        m.fromArray(a, i * 16);
        const yaw = Math.atan2(fwd.x, fwd.z) + Math.PI; // our characters face -z
        if (set.kind === "chair") {
          for (let k = 0; k < riders; k++) {
            const look = this.looks[(i * 7 + k * 13) % LOOKS];
            const sx = -0.95 + (k * 1.9) / 3 + (riders < 4 ? 0.3 : 0);
            seat.set(sx, -2.52, -0.02).applyMatrix4(m);
            const lod = lodFor(c, seat.x, seat.y - 1, seat.z, 420);
            if (lod < 0) continue;
            seatedPose(pose, c.time, i * 3.1 + k, true);
            pose.crouch = 0;
            c.batch.add(seat.x, seat.y - HIP_H * look.scale + 0.06, seat.z, yaw, pose, look, lod);
            this.drawn++;
          }
        } else {
          // T-bar / platter: rider stands on the snow at the end of the hanger, towed uphill
          m.decompose(p, q, sc);
          for (let k = 0; k < riders; k++) {
            const look = this.looks[(i * 5 + k * 11) % LOOKS];
            const lat = riders === 2 ? (k ? 0.38 : -0.38) : 0;
            seat.set(lat, -3.25, 0).applyMatrix4(m);
            const gx = seat.x + fwd.x * 0.25, gz = seat.z + fwd.z * 0.25;
            const gy = this.world.heightAt(gx, gz);
            const lod = lodFor(c, gx, gy, gz, 420);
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
  }
}
