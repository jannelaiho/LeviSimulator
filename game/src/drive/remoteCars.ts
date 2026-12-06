/**
 * (remotecar) Other players' vehicles drawn with the same detailed models as our own (src/drive/models.ts): kind and paint
 * come off the wire (WireState veh / vcol: the paint colour, which also picks the car body style via carVariant, exactly as
 * on the driver's screen). src/net/remotes.ts calls draw() for remote drivers closer than ~150 m and uses its boxy stand-in
 * beyond that.
 *
 * Synced: kind, colour (+ body style), position / yaw / speed, damage tier (F.carDmgA / B) and rollover (F.carFlip).
 * Derived here: wheel spin from the speed, front-wheel steer from the yaw rate, brake lights from slowing down, headlights
 * at night, off-road sinking (as the old prop styling did). Not synced, so left clean: roof snow / frost / windscreen snow,
 * which side was dented (the tier is drawn as front-end damage).
 */
import * as THREE from "three";
import type { VehicleKind, VehicleState } from "../sim/driveTypes";
import { VEHICLE_SPECS } from "../sim/vehicle";
import { F } from "../net/protocol";
import type { RemoteCarView } from "../net/remotes";
import { disposeModel, makeVehicleModel, setModelLights, setModelSnow, type VehicleModel } from "./models";
import { applyDamageLook } from "./crash";

type Place = (m: VehicleModel, x: number, z: number, yaw: number, kind: VehicleKind, steer: number, speed: number, dt: number) => void;
type IsSoft = (x: number, z: number) => boolean;

interface Entry {
  key: string;
  m: VehicleModel;
  /** stand-in vehicle state for applyDamageLook (dents / bumpers / glass / rollover) */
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
}

const DENT: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 0, 0],
  [0.3, 0, 0.1, 0],
  [0.6, 0.25, 0.2, 0.15],
  [1, 0.5, 0.35, 0.3],
];

export class RemoteCars {
  private cars = new Map<number, Entry>();
  /** set by DriveSystem.update each frame: 0 day .. 1 night, render time */
  dark = 0;
  time = 0;
  private frame = 0;

  constructor(
    private group: THREE.Group,
    private place: Place,
    private offRoad: IsSoft,
  ) {}

  get count(): number {
    return this.cars.size;
  }

  /** Draw remote player `id`'s vehicle this frame; returns where it was put (null = could not). */
  draw(id: number, kind: VehicleKind, color: number, x: number, z: number, yaw: number, speed: number, flags: number, dt: number): RemoteCarView | null {
    const key = `${kind}:${color}`;
    let e = this.cars.get(id);
    if (e && e.key !== key) {
      this.drop(id);
      e = undefined;
    }
    if (!e) {
      const hex = "#" + (color & 0xffffff).toString(16).padStart(6, "0");
      const m = makeVehicleModel(kind, hex); // same colour string -> same body style (carVariant) as the driver sees
      this.group.add(m.root);
      const v = { id: 100000 + id, kind, dent: [0, 0, 0, 0], bumper: [0, 0], cracked: false, airbag: false, flip: null, air: false } as unknown as VehicleState;
      e = { key, m, v, yaw, speed, steer: 0, brake: 0, roll: 0, off: 0, sink: 0, px: x, pz: z, seen: 0 };
      this.cars.set(id, e);
    }
    e.seen = this.frame;
    const m = e.m;
    m.root.visible = true;
    // steer from the yaw rate (only the yaw is synced), brake lights from slowing down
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
    // off-road for a while: sinks into deep snow (same rule the boxy prop had, src/drive/crash.ts styleRemote)
    const mv = dt > 0 ? Math.hypot(x - e.px, z - e.pz) / dt : 0;
    e.px = x;
    e.pz = z;
    e.off = this.offRoad(x, z) ? Math.min(10, e.off + mv * dt) : 0;
    const small = kind === "snowmobile" || kind === "kicksled";
    const tgt = Math.max(0, Math.min(1, (e.off - 3) / 7)) * (small ? 0.08 : 0.38) * (mv < 1.5 ? 1 : 0.55);
    e.sink += (tgt - e.sink) * (1 - Math.exp(-(tgt > e.sink ? 1.6 : 0.8) * dt));
    m.root.position.y -= e.sink;
    const y = m.root.position.y;
    // damage tier + rollover onto the roof (eased over, eased back)
    const tier = (flags & F.carDmgA ? 1 : 0) | (flags & F.carDmgB ? 2 : 0);
    const flipped = (flags & F.carFlip) !== 0;
    e.roll += Math.max(-dt * 5, Math.min(dt * 5, (flipped ? Math.PI : 0) - e.roll));
    const v = e.v as unknown as {
      dent: number[] | null;
      bumper: number[] | null;
      cracked: boolean;
      flip: { roll: number; pitch: number; rest: boolean } | null;
    };
    v.dent = tier ? [...DENT[tier]] : null;
    v.bumper = tier >= 3 ? [2, 1] : tier >= 2 ? [1, 0] : null;
    v.cracked = tier >= 2;
    v.flip = e.roll > 0.001 ? { roll: e.roll, pitch: 0, rest: e.roll >= Math.PI - 0.01 } : null;
    applyDamageLook(m, e.v, y, dt);
    // lights: driven = headlights on (bright at night), brake lights while slowing
    m.tail.color.setHex(e.brake > 0 ? 0xff1a10 : 0xb01010);
    setModelLights(m, true, this.dark);
    setModelSnow(m, 0, 0, false);
    if (m.beam) {
      m.beam.visible = this.dark > 0.05 && !flipped;
      (m.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * this.dark;
    }
    for (const b of m.blue) b.color.setHex(Math.sin(this.time * 9) > 0 ? 0xff9a1a : 0x3a2a10); // as our own driven vehicle
    const seatY = m.shape?.seatY;
    return { y, seatY, seatZ: seatY !== undefined ? m.shape?.seatZ : undefined };
  }

  /** Stop drawing remote player `id`'s vehicle (out of range, got out, left). */
  drop(id: number): void {
    const e = this.cars.get(id);
    if (!e) return;
    disposeModel(e.m);
    this.cars.delete(id);
  }

  /** Per frame before the remotes draw: models nobody claimed last frame are dropped (a remote that vanished mid-drive). */
  sweep(): void {
    for (const [id, e] of this.cars) if (this.frame - e.seen > 2) this.drop(id);
    this.frame++;
  }
}
