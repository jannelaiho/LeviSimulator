import * as THREE from "three";
import { disposeModel, makeVehicleModel, setModelLights, setModelSnow, type VehicleModel } from "../drive/models";
import { skyNight } from "../drive/vehicleLook";
import type { World } from "../types";
import { SLED_PAINTS } from "./paints";
import type { ParkedSled } from "./share";
import type { Stand } from "./solid";

const SHOW_M = 180;
const APART_M = 1.7;
/** closer than this two sleds stand in each other; side by side they are at least a sled's width apart */
const SAME_PLACE_M = 1;
/** places to try, in metres to the right and ahead */
const SHIFTS = [
  [0, 0],
  [APART_M, 0],
  [-APART_M, 0],
  [2 * APART_M, 0],
  [-2 * APART_M, 0],
  [0, 3.4],
  [APART_M, 3.4],
  [-APART_M, 3.4],
] as const;

type At = { x: number; z: number };
const apart = (a: At, b: At): boolean => Math.hypot(a.x - b.x, a.z - b.z) >= SAME_PLACE_M;

/** Sleds of players who share a cabin stand on the same place: move the later ones to free ground beside or ahead. */
export function standClear(p: ParkedSled, taken: readonly At[], clear: (x: number, z: number) => boolean): At {
  const fx = -Math.sin(p.yaw),
    fz = -Math.cos(p.yaw);
  for (const [side, ahead] of SHIFTS) {
    const at = { x: p.x - fz * side + fx * ahead, z: p.z + fx * side + fz * ahead };
    if (!taken.every((t) => apart(t, at))) continue;
    if ((!side && !ahead) || [-1, 0, 1].every((f) => clear(at.x + fx * f, at.z + fz * f))) return at;
  }
  return { x: p.x, z: p.z };
}

/** Draws the parked snowmobiles of the other players near this one. */
export class ParkedSleds {
  private readonly group = new THREE.Group();
  private readonly models = new Map<number, VehicleModel>();
  private readonly places = new Map<number, { for: ParkedSled; at: At }>();
  readonly stands: Stand[] = [];

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly clear: (x: number, z: number) => boolean,
  ) {
    this.group.name = "parked-own-sleds";
    scene.add(this.group);
  }

  get count(): number {
    return this.models.size;
  }

  /** Rebuilds the sleds in range. `ridden` tells whose machine is under them right now. True when one came, went or moved. */
  refresh(
    others: ReadonlyMap<number, ParkedSled>,
    mine: { x: number; z: number } | null,
    px: number,
    pz: number,
    hour: number,
    ridden: (id: number) => boolean,
  ): boolean {
    let changed = false;
    const taken = mine ? [mine] : [];
    for (const id of [...this.models.keys()]) if (!others.has(id)) changed = this.drop(id) || changed;
    for (const id of [...others.keys()].sort((a, b) => a - b)) {
      const p = others.get(id)!;
      if (ridden(id) || Math.hypot(p.x - px, p.z - pz) > SHOW_M) {
        changed = this.drop(id) || changed;
        continue;
      }
      const had = this.places.get(id);
      const stays = had && had.for.x === p.x && had.for.z === p.z && taken.every((t) => apart(t, had.at));
      const at = stays ? had.at : standClear(p, taken, this.clear);
      if (!stays) this.places.set(id, { for: p, at });
      taken.push(at);
      changed = this.place(id, p, at.x, at.z, hour) || changed;
    }
    return changed;
  }

  private place(id: number, p: ParkedSled, x: number, z: number, hour: number): boolean {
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
    const y = Math.max((front + back) / 2, w.heightAt(x, z) - 0.05);
    m.root.position.set(x, y, z);
    m.root.rotation.set(Math.atan2(front - back, 2), p.yaw, 0, "YXZ");
    m.tail.color.setHex(0x5a0a0a);
    setModelLights(m, false, skyNight(hour));
    setModelSnow(m, 0, 0, false);
    return this.stand(id, x, y, z, p.yaw);
  }

  private stand(id: number, x: number, y: number, z: number, yaw: number): boolean {
    const q = this.stands.find((o) => o.id === id);
    if (q && q.x === x && q.y === y && q.z === z && q.yaw === yaw) return false;
    if (q) Object.assign(q, { x, y, z, yaw, solid: false });
    else this.stands.push({ id, x, y, z, yaw, solid: false });
    return true;
  }

  private drop(id: number): boolean {
    this.places.delete(id);
    const m = this.models.get(id);
    if (!m) return false;
    disposeModel(m);
    this.models.delete(id);
    const i = this.stands.findIndex((o) => o.id === id);
    if (i >= 0) this.stands.splice(i, 1);
    return true;
  }

  dispose(): void {
    for (const id of [...this.models.keys()]) this.drop(id);
    this.group.removeFromParent();
  }
}
