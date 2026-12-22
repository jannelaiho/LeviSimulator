import * as THREE from "three";
import { disposeModel, makeVehicleModel, setModelLights, setModelSnow, type VehicleModel } from "../drive/models";
import { skyNight } from "../drive/vehicleLook";
import type { World } from "../types";
import { SLED_PAINTS } from "./paints";
import type { ParkedSled } from "./share";

const SHOW_M = 180;
const APART_M = 1.7;
const MOVES = 8;

/** Sleds of players who share a cabin stand on the same place: shift the later ones sideways. */
export function standClear(p: ParkedSled, taken: readonly { x: number; z: number }[]): { x: number; z: number } {
  const rx = Math.cos(p.yaw),
    rz = -Math.sin(p.yaw);
  for (let i = 0; i < MOVES; i++) {
    const x = p.x + rx * APART_M * i,
      z = p.z + rz * APART_M * i;
    if (!taken.some((t) => Math.hypot(t.x - x, t.z - z) < APART_M - 0.1)) return { x, z };
  }
  return { x: p.x, z: p.z };
}

/** Draws the parked snowmobiles of the other players near this one. */
export class ParkedSleds {
  private readonly group = new THREE.Group();
  private readonly models = new Map<number, VehicleModel>();

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
  ) {
    this.group.name = "parked-own-sleds";
    scene.add(this.group);
  }

  get count(): number {
    return this.models.size;
  }

  /** Rebuilds the sleds in range. `ridden` tells whose machine is under them right now. */
  refresh(
    others: ReadonlyMap<number, ParkedSled>,
    mine: { x: number; z: number } | null,
    px: number,
    pz: number,
    hour: number,
    ridden: (id: number) => boolean,
  ): void {
    const taken = mine ? [mine] : [];
    for (const id of [...this.models.keys()]) if (!others.has(id)) this.drop(id);
    for (const id of [...others.keys()].sort((a, b) => a - b)) {
      const p = others.get(id)!;
      if (ridden(id) || Math.hypot(p.x - px, p.z - pz) > SHOW_M) {
        this.drop(id);
        continue;
      }
      const at = standClear(p, taken);
      taken.push(at);
      this.place(id, p, at.x, at.z, hour);
    }
  }

  private place(id: number, p: ParkedSled, x: number, z: number, hour: number): void {
    const color = SLED_PAINTS[p.paint].hex;
    let m = this.models.get(id);
    if (m && m.root.userData.paint !== p.paint) {
      this.drop(id);
      m = undefined;
    }
    if (!m) {
      m = makeVehicleModel("snowmobile", color);
      m.root.userData.paint = p.paint;
      if (m.beam) m.beam.visible = false;
      this.models.set(id, m);
      this.group.add(m.root);
    }
    const w = this.world;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const front = w.heightAt(x + fx, z + fz),
      back = w.heightAt(x - fx, z - fz);
    m.root.position.set(x, Math.max((front + back) / 2, w.heightAt(x, z) - 0.05), z);
    m.root.rotation.set(Math.atan2(front - back, 2), p.yaw, 0, "YXZ");
    m.tail.color.setHex(0x5a0a0a);
    setModelLights(m, false, skyNight(hour));
    setModelSnow(m, 0, 0, false);
  }

  private drop(id: number): void {
    const m = this.models.get(id);
    if (!m) return;
    disposeModel(m);
    this.models.delete(id);
  }

  dispose(): void {
    for (const id of [...this.models.keys()]) this.drop(id);
    this.group.removeFromParent();
  }
}
