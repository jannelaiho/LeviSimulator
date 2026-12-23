import { CAR_STAYS_S, doorsOf } from "./carSeat";
import * as THREE from "three";
import type { VehicleKind, VehicleState } from "../sim/driveTypes";
import { VEHICLE_SPECS } from "../sim/vehicle";
import { F } from "../net/protocol";
import type { RemoteCarView } from "../net/remotes";
import { disposeModel, makeVehicleModel, setModelLights, setModelSnow, setModelDetail, type VehicleModel } from "./models";
import { applyDamageLook } from "./crash";
import { vehicleAir } from "../fx/vehicleAir";
import { GroundShade } from "./groundShade";
import { quality } from "../render/quality";
import { outOfSight } from "../render/outOfSight";

type Place = (m: VehicleModel, x: number, z: number, yaw: number, kind: VehicleKind, steer: number, speed: number, dt: number) => void;
type IsSoft = (x: number, z: number) => boolean;

interface Entry {
  key: string;
  m: VehicleModel;
  v: VehicleState;
  yaw: number;
  speed: number;
  steer: number;
  brake: number;
  roll: number;
  off: number;
  sink: number;
  px: number;
  pz: number;
  seen: number;
  whole: boolean;
  sound: boolean;
  /** seconds an empty car still stands here, until this player's own copy of it does */
  left: number;
}

const DENT: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 0, 0],
  [0.3, 0, 0.1, 0],
  [0.6, 0.25, 0.2, 0.15],
  [1, 0.5, 0.35, 0.3],
];

const WHOLE_M = { low: 25, medium: 60, high: 90 } as const;
const WHOLE_BAND_M = 5;
const CAR_SEEN_M = 6;
const BEAM_MID_M = 11;
const BEAM_SEEN_M = 12;
const PLAIN_TAN = Math.tan((65 * Math.PI) / 360);

/** `zoom`: how much larger the view shows things than with the plain camera, as through binoculars. */
export const drawnWhole = (dist: number, was: boolean, tier: keyof typeof WHOLE_M, zoom: number): boolean =>
  dist / Math.max(1, zoom) > WHOLE_M[tier] + (was ? 0 : WHOLE_BAND_M);

export const viewZoom = (fov: number, zoom: number): number => (zoom * PLAIN_TAN) / Math.tan((fov * Math.PI) / 360);

export class RemoteCars {
  private cars = new Map<number, Entry>();
  dark = 0;
  time = 0;
  zoom = 1;
  private frame = 0;
  // friends are drawn after traffic has sent its own patches to the screen
  private shade = new GroundShade();
  private shadedFrame = 0;

  constructor(
    private group: THREE.Group,
    private place: Place,
    private offRoad: IsSoft,
  ) {
    group.add(this.shade.mesh);
  }

  get count(): number {
    return this.cars.size;
  }

  draw(
    id: number,
    kind: VehicleKind,
    color: number,
    x: number,
    z: number,
    yaw: number,
    speed: number,
    flags: number,
    dt: number,
    dist: number,
    frustum: THREE.Frustum | null = null,
  ): RemoteCarView | null {
    const key = `${kind}:${color}`;
    let e = this.cars.get(id);
    if (e && e.key !== key) {
      this.drop(id);
      e = undefined;
    }
    if (!e) {
      const hex = "#" + (color & 0xffffff).toString(16).padStart(6, "0");
      const m = makeVehicleModel(kind, hex);
      this.group.add(m.root);
      const v = { id: 100000 + id, kind, dent: [0, 0, 0, 0], bumper: [0, 0], cracked: false, airbag: false, flip: null, air: false } as VehicleState;
      e = { key, m, v, yaw, speed, steer: 0, brake: 0, roll: 0, off: 0, sink: 0, px: x, pz: z, seen: 0, whole: false, sound: true, left: 0 };
      this.cars.set(id, e);
    }
    e.seen = this.frame;
    e.left = 0;
    const m = e.m;
    if (dt > 0) {
      let dy = yaw - e.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const sp = VEHICLE_SPECS[kind];
      const want = Math.abs(speed) > 0.5 ? THREE.MathUtils.clamp(((dy / dt) * sp.wheelbase) / Math.max(1.5, Math.abs(speed)) / sp.steer, -1, 1) : e.steer;
      e.steer += (want - e.steer) * (1 - Math.exp(-6 * dt));
      const acc = (speed - e.speed) / dt;
      e.brake = acc < -2.2 && speed > 0.5 ? 0.35 : Math.max(0, e.brake - dt);
    }
    e.yaw = yaw;
    e.speed = speed;
    this.place(m, x, z, yaw, kind, e.steer, speed, dt);
    const mv = dt > 0 ? Math.hypot(x - e.px, z - e.pz) / dt : 0;
    e.px = x;
    e.pz = z;
    e.off = this.offRoad(x, z) ? Math.min(10, e.off + mv * dt) : 0;
    const small = kind === "snowmobile" || kind === "kicksled";
    const tgt = Math.max(0, Math.min(1, (e.off - 3) / 7)) * (small ? 0.08 : 0.38) * (mv < 1.5 ? 1 : 0.55);
    e.sink += (tgt - e.sink) * (1 - Math.exp(-(tgt > e.sink ? 1.6 : 0.8) * dt));
    m.root.position.y -= e.sink;
    const y = m.root.position.y;
    const tier = (flags & F.carDmgA ? 1 : 0) | (flags & F.carDmgB ? 2 : 0);
    const flipped = (flags & F.carFlip) !== 0;
    e.roll += Math.max(-dt * 5, Math.min(dt * 5, (flipped ? Math.PI : 0) - e.roll));
    const v = e.v as {
      dent: number[] | null;
      bumper: number[] | null;
      cracked: boolean;
      flip: { roll: number; pitch: number; rest: boolean } | null;
    };
    v.dent = tier ? [...DENT[tier]] : null;
    v.bumper = tier >= 3 ? [2, 1] : tier >= 2 ? [1, 0] : null;
    v.cracked = tier >= 2;
    v.flip = e.roll > 0.001 ? { roll: e.roll, pitch: 0, rest: e.roll >= Math.PI - 0.01 } : null;
    e.whole = drawnWhole(dist, e.whole, quality.tier, this.zoom);
    e.sound = !tier && !v.flip && !m.root.userData.crash;
    this.fit(e);
    applyDamageLook(m, e.v, y, dt);
    m.doors?.update(m.body, m.paint, m.detail === "whole");
    const lit = this.dark > 0.05 && !flipped;
    m.root.visible = !frustum || !!v.flip || !this.unseen(frustum, x, y, z, yaw, dist, lit);
    if (m.root.visible) this.dress(e, lit);
    if (!v.flip) vehicleAir.run(kind, x, y, z, yaw, speed, e.off > 0, dt);
    if (!v.flip && m.root.visible) this.shadeUnder(e, kind);
    const seatY = m.shape?.seatY;
    return {
      y,
      pitch: m.root.rotation.x + m.motion.dive,
      roll: m.root.rotation.z + m.motion.lean,
      seatY,
      seatZ: seatY !== undefined ? m.shape?.seatZ : undefined,
      doors: doorsOf(kind, m.shape, !!v.flip),
    };
  }

  private unseen(frustum: THREE.Frustum, x: number, y: number, z: number, yaw: number, dist: number, lit: boolean): boolean {
    if (!outOfSight(frustum, x, y + 1, z, CAR_SEEN_M, dist)) return false;
    return !lit || outOfSight(frustum, x - Math.sin(yaw) * BEAM_MID_M, y, z - Math.cos(yaw) * BEAM_MID_M, BEAM_SEEN_M, dist);
  }

  private fit({ m, whole, sound }: Entry): void {
    const joined = m.doors?.shut ?? true;
    setModelDetail(m, !sound ? "parts" : whole ? "whole" : joined ? "joined" : "parts");
  }

  private dress(e: Entry, lit: boolean): void {
    const m = e.m;
    m.tail.color.setHex(e.brake > 0 ? 0xff1a10 : 0xb01010);
    setModelLights(m, true, this.dark);
    setModelSnow(m, 0, 0, false);
    if (m.beam) {
      m.beam.visible = lit;
      (m.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * this.dark;
    }
    for (const b of m.blue) b.color.setHex(Math.sin(this.time * 9) > 0 ? 0xff9a1a : 0x3a2a10);
  }

  at(x: number, z: number, within: number): VehicleModel | null {
    for (const e of this.cars.values()) if (Math.hypot(e.px - x, e.pz - z) < within) return e.m;
    return null;
  }

  private shadeUnder(e: Entry, kind: VehicleKind): void {
    if (this.shadedFrame !== this.frame) {
      this.shadedFrame = this.frame;
      this.shade.restart();
    }
    e.m.root.updateWorldMatrix(true, false);
    this.shade.add(e.m.root.matrixWorld, VEHICLE_SPECS[kind].len, VEHICLE_SPECS[kind].wid, e.sink);
    this.shade.show();
  }

  /** Remote player `id` has got out: the car stays until the message about it is here. */
  leave(id: number): void {
    const e = this.cars.get(id);
    if (!e) return;
    e.left = CAR_STAYS_S;
    if (e.m.root.visible) return;
    e.m.root.visible = true;
    this.dress(e, this.dark > 0.05 && !e.v.flip);
  }

  /** Stop drawing remote player `id`'s vehicle (out of range, got out, left). */
  drop(id: number): void {
    const e = this.cars.get(id);
    if (!e) return;
    disposeModel(e.m);
    this.cars.delete(id);
  }

  sweep(dt: number, stands: (x: number, z: number) => boolean): void {
    if (this.shadedFrame !== this.frame) {
      this.shade.restart();
      this.shade.show();
    }
    for (const [id, e] of this.cars) if (e.left <= 0 && this.frame - e.seen > 2) this.drop(id);
    this.frame++;
    for (const [id, e] of this.cars) {
      if (e.left <= 0) continue;
      e.left -= dt;
      if (e.left <= 0 || stands(e.px, e.pz)) {
        this.drop(id);
        continue;
      }
      e.seen = this.frame;
      this.fit(e);
      e.m.doors?.update(e.m.body, e.m.paint, e.m.detail === "whole");
      this.shadeUnder(e, e.v.kind);
    }
  }
}
