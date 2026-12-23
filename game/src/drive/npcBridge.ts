import type { NpcSystem } from "../npc";
import type { Gait } from "../npc/anim";
import type { Look } from "../npc/rig";
import type { VehicleKind } from "../sim/driveTypes";
import type { NpcTrafficCar, SolidCar } from "../npc/vehicles";

export type NpcCar = NpcTrafficCar;
export interface NpcBody {
  x: number;
  y: number;
  z: number;
  r: number;
  h: number;
  kind?: string;
  role?: string | null;
  gait?: Gait;
  look?: Look | null;
  gaitUnit?: number;
}

const POLICE_VAN = 6;

export function npcKind(type: number, style?: number): VehicleKind | null {
  if (type === 0 && style === 8) return "pickup";
  if (type === 0 && style === 9) return "van";
  return type === 0 ? "car" : type === 1 ? "taxi" : type === 3 ? "snowmobile" : type === 5 ? "snowcat" : type === POLICE_VAN ? "police" : null;
}
export const NPC_REFUSALS: Record<number, string> = {
  2: "The bus driver locks the doors.",
  4: "The snowplough driver is 140 kg of pure 'no'.",
  [POLICE_VAN]: "With the poliisi in it? Even you are not that drunk.",
};

export function npcCars(n: NpcSystem, out?: NpcCar[]): NpcCar[] {
  return n.traffic.activeTrafficCars(out);
}

export function npcCarsToTake(n: NpcSystem, out: NpcCar[]): NpcCar[] {
  npcCars(n, out);
  n.police.addEmptyVans(out);
  return out;
}

export function kindToTake(n: NpcSystem, c: NpcCar): VehicleKind | null {
  return c.type === POLICE_VAN && !n.police.isEmpty(c) ? null : npcKind(c.type, c.style);
}

export function npcBodies(n: NpcSystem): NpcBody[] {
  return n.collisionBodies;
}

export function removeNpcCar(c: NpcCar): void {
  c.active = false;
}

export function crashNpcCar(n: NpcSystem, c: NpcCar, vx: number, vz: number, spin: number, hold: number, towed: boolean, dmg: number): boolean {
  return n.traffic.crashTrafficCar(c, vx, vz, spin, hold, towed, dmg);
}

/** Drivable / parked cars (the player's included) traffic must keep clear of (src/npc/vehicles.ts solids). */
export function setNpcSolids(n: NpcSystem, cars: readonly SolidCar[]): void {
  n.traffic.solids = cars;
}
