import { npcLiftClosedAt } from "../weather/runtime";
import * as THREE from "three";
import type { World } from "../types";
import { idlePose, seatedPose, skiPose } from "./anim";
import { lodFor, slopeLife, unseen, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, HIP_H, type Look } from "./rig";
import { towPose } from "../player/ridePose";
import { TOW_BESIDE, TOW_LENGTH } from "../world/liftShapes";
import { hash01, Rng } from "./rng";
import { chairSeatOffset, LiftBoarding, type QueueSource } from "./boarding";
import { dist2 } from "../sim/dist";

type CarrierKind = "chair" | "gondola" | "tbar" | "platter";
interface CarrierSet {
  mesh: THREE.InstancedMesh;
  kind: CarrierKind;
  load: Int8Array;
  last: Float32Array;
  /** who boarded this carrier from the queue, so they are the ones seated and the ones who get off at the top */
  own: (Look[] | null)[];
  /** whose first rider is drawn by somebody else, or has jumped */
  away: Uint8Array;
  /** for how many seconds a player's own has stood in for it */
  gone: Float32Array;
}

/** The first seat of a chair, whose rider somebody else draws for a while. */
export interface TakenSeat {
  x: number;
  y: number;
  z: number;
  /** the way the lift goes */
  yaw: number;
  look: Look;
  /** the lift draws the rider again */
  giveBack(): void;
}

const SEAT_Y = -2.52;
const SEAT_Z = -0.02;
/** a chair a player only passes keeps its riders; one left out this long comes back empty */
const EMPTY_AFTER_S = 4;
const NEXT_CHAIR_M = 5;
const BESIDE_LINE_M = 8;
const BEHIND_COST = 4;

/** The last bits of the colours say which seat a rider had: many share a look, and those who came from the queue look different in every game. The hat and gloves, because the previous version tells people apart by the seed, jacket and trousers. */
export function seatLook(look: Look, carrier: number, seat: number): Look {
  const n = carrier * SEATS_MAX + seat;
  return { ...look, hat: tagged(look.hat, n), glove: tagged(look.glove, n >> 6) };
}
const SEATS_MAX = 4;
const SEAT_BITS = 0x030303;
const tagged = (c: THREE.Color, n: number): THREE.Color => new THREE.Color((c.getHex() & ~SEAT_BITS) | (n & 3) | ((n & 12) << 6) | ((n & 48) << 12));
export const sameSeat = (a: Look, b: Look): boolean => (((a.hat.getHex() ^ b.hat.getHex()) | (a.glove.getHex() ^ b.glove.getHex())) & SEAT_BITS) === 0;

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
  party: number;
}
const GLIDE_S = 1;
/** Who gets off skis on as one of these. */
export interface OffLift {
  expectOffLift(x: number, z: number, fx: number, fz: number): void;
  offLift(c: Ctx, x: number, z: number, fx: number, fz: number, v: number, look: Look, party: number): boolean;
}
/** Riders are drawn out to this range, so they may only appear / vanish beyond it or off-screen. */
const FAR = 420;
/** Further off nobody can be seen getting off at the next frame, so where the carrier is need not be kept. */
const KEPT_M = FAR + 80;
const LOOKS = 48;
const CARRIERS: Partial<Record<string, CarrierKind>> = {
  "lift-carrier-chair": "chair",
  "lift-carrier-bubble": "chair",
  "lift-carrier-gondola": "gondola",
  "lift-carrier-tbar": "tbar",
  "lift-carrier-platter": "platter",
};
/** The first rider stands to the right of the stick, the second to its left. */
const towSide = (k: number): number => (k ? 1 : -1);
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
    private skiers?: QueueSource & OffLift,
  ) {
    if (skiers) this.boarding = new LiftBoarding(world, skiers);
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
      const kind = CARRIERS[im.name];
      if (kind)
        this.sets.push({
          mesh: im,
          kind,
          load: new Int8Array(im.count).fill(-1),
          last: new Float32Array(im.count * 7),
          own: new Array<Look[] | null>(im.count).fill(null),
          away: new Uint8Array(im.count),
          gone: new Float32Array(im.count),
        });
    });
  }

  get boardingDrawn(): number {
    return this.boarding?.drawn ?? 0;
  }

  get boardedCount(): number {
    return this.boarding?.boarded ?? 0;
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
      const up = set.mesh.userData.up as Uint8Array;
      const taken = set.mesh.userData.taken as Uint8Array;
      for (let i = 0; i < n; i++) {
        const x = a[i * 16 + 12],
          y = a[i * 16 + 13],
          z = a[i * 16 + 14];
        if (up[i] !== 1) {
          if (set.load[i] > 0 && !taken[i]) this.dismount(c, set, i);
          set.load[i] = -1;
          set.own[i] = null;
          set.away[i] = 0;
          continue;
        }
        const dx = x - c.cam.x,
          dz = z - c.cam.z;
        const away2 = dx * dx + dz * dz;
        const kept = away2 <= KEPT_M * KEPT_M;
        if (kept) fwd.set(a[i * 16 + 8], 0, a[i * 16 + 10]).normalize();
        if (set.load[i] < 0) {
          const h = hash01(i, set.kind.length, 31);
          const boarded = set.kind === "chair" && !taken[i] && this.boarding ? this.boarding.claim(x, y, z) : null;
          if (taken[i]) set.load[i] = 0;
          else if (boarded) {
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
        if (!kept) {
          set.last[i * 7] = set.last[i * 7 + 2] = 0;
          continue;
        }
        this.remember(set, a, i);
        set.gone[i] = taken[i] ? set.gone[i] + c.dt : 0;
        if (set.gone[i] > EMPTY_AFTER_S) set.load[i] = 0;
        const riders = set.load[i];
        if (riders <= 0 || taken[i] || away2 > FAR * FAR) continue;
        m.fromArray(a, i * 16);
        const yaw = Math.atan2(fwd.x, fwd.z) + Math.PI;
        if (set.kind === "chair") {
          for (let k = set.away[i]; k < riders; k++) {
            const look = this.chairLook(set, i, k);
            const sx = chairSeatOffset(k, riders);
            seat.set(sx, SEAT_Y, SEAT_Z).applyMatrix4(m);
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
            const lat = towSide(k) * TOW_BESIDE;
            seat.set(lat, -TOW_LENGTH[set.kind], 0).applyMatrix4(m);
            const gx = seat.x + fwd.x * 0.25,
              gz = seat.z + fwd.z * 0.25;
            const gy = this.world.heightAt(gx, gz);
            const lod = lodFor(c, gx, gy, gz, FAR);
            if (lod < 0) continue;
            const slope = Math.atan2(this.world.heightAt(x + fwd.x * 6, z + fwd.z * 6) - this.world.heightAt(x - fwd.x * 6, z - fwd.z * 6), 12);
            skiPose(pose, 0, 0.1, 0, slope, c.time, i + k);
            pose.torsoPitch = 0.05;
            towPose(pose, lat < 0);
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

  private chairLook(set: CarrierSet, i: number, k: number): Look {
    return set.own[i]?.[k] ?? this.looks[(i * 7 + k * 13) % LOOKS];
  }

  /** Hands over the first rider of the next chair up the line from x, z (fx, fz is the way up), or of the last one behind when none is ahead. */
  takeSeat(x: number, z: number, fx: number, fz: number, reach: number): TakenSeat | null {
    let best: CarrierSet | null = null;
    let at = -1;
    let cost = reach;
    for (const set of this.sets) {
      if (set.kind !== "chair") continue;
      const a = set.mesh.instanceMatrix.array;
      const up = set.mesh.userData.up as Uint8Array;
      const taken = set.mesh.userData.taken as Uint8Array;
      for (let i = 0; i < set.mesh.count; i++) {
        if (up[i] !== 1 || taken[i]) continue;
        const dx = a[i * 16 + 12] - x;
        const dz = a[i * 16 + 14] - z;
        const along = dx * fx + dz * fz;
        if (Math.abs(dx * fz - dz * fx) > BESIDE_LINE_M || Math.abs(along) < NEXT_CHAIR_M) continue;
        const c = along > 0 ? along : -along * BEHIND_COST;
        if (c < cost) [best, at, cost] = [set, i, c];
      }
    }
    if (!best) return null;
    const { mesh, load, own, away } = best;
    if (load[at] <= 0) {
      load[at] = 1;
      own[at] = null;
    }
    away[at] = 1;
    m.fromArray(mesh.instanceMatrix.array, at * 16);
    seat.set(chairSeatOffset(0, load[at]), SEAT_Y, SEAT_Z).applyMatrix4(m);
    return {
      x: seat.x,
      y: seat.y,
      z: seat.z,
      yaw: Math.atan2(m.elements[8], m.elements[10]),
      look: this.chairLook(best, at, 0),
      giveBack: () => {
        away[at] = 0;
      },
    };
  }

  private remember(set: CarrierSet, a: Float32Array, i: number): void {
    const L = set.last,
      o = i * 7;
    L[o] = a[i * 16 + 12];
    L[o + 1] = a[i * 16 + 13];
    L[o + 2] = a[i * 16 + 14];
    L[o + 3] = fwd.x;
    L[o + 4] = fwd.z;
    const rl = dist2(a[i * 16], a[i * 16 + 2]) || 1;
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
    const chair = set.kind === "chair";
    if (riders > set.away[i]) this.skiers?.expectOffLift(x, z, L[o + 3], L[o + 4]);
    for (let k = set.away[i]; k < riders; k++) {
      const look = chair ? this.chairLook(set, i, k) : this.looks[(i * 5 + k * 11) % LOOKS];
      const lat = chair ? chairSeatOffset(k, riders) : towSide(k) * TOW_BESIDE;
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
        look: seatLook(look, i, k),
        seed: i * 3.1 + k,
        party: i,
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
        this.leave(j);
        continue;
      }
      if (d.t >= GLIDE_S && this.skiers?.offLift(c, d.x, d.z, d.fx, d.fz, v, d.look, d.party)) this.leave(j);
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

  /** one of those who have just got off and glide away from the lift is the one asked for */
  glides(is: (look: Look, x: number, z: number) => boolean): boolean {
    return this.off.some((d) => is(d.look, d.x, d.z));
  }

  private leave(j: number): void {
    this.off[j] = this.off[this.off.length - 1];
    this.off.pop();
  }
}
