/**
 * Read-only-ish access to NPC traffic and bodies for hijacking and pushing.
 * Narrow public views of NpcSystem, shared by hijacking, pushing and audio.
 */
import type { NpcSystem } from "../npc";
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
}

/** NPC vehicle type index -> what the player gets. null = cannot be taken. */
export function npcKind(type: number, style?: number): VehicleKind | null {
  if (type === 0 && style === 8) return "pickup"; // (vehicles) traffic pickups / vans stay what they are
  if (type === 0 && style === 9) return "van";
  return type === 0 ? "car" : type === 1 ? "taxi" : type === 3 ? "snowmobile" : type === 5 ? "snowcat" : null;
}
export const NPC_REFUSALS: Record<number, string> = {
  2: "The bus driver locks the doors and gives you a long, silent Finnish stare.",
  4: "The snowplough driver is 140 kg of pure 'no'. He does not get out.",
  6: "Steal the POLIISI van? Even you are not that drunk. Yet.",
};

export function npcCars(n: NpcSystem): NpcCar[] {
  return n.traffic.activeTrafficCars();
}

export function npcBodies(n: NpcSystem): NpcBody[] {
  return n.collisionBodies;
}

/** Take an NPC vehicle off the road (it respawns elsewhere later). */
export function removeNpcCar(c: NpcCar): void {
  c.active = false;
}

/** (crash) Knock an NPC traffic car: slide + spin, hazards for `hold` s, then drive on (or get towed when unseen). */
export function crashNpcCar(n: NpcSystem, c: NpcCar, vx: number, vz: number, spin: number, hold: number, towed: boolean, dmg: number): boolean {
  return n.traffic.crashTrafficCar(c, vx, vz, spin, hold, towed, dmg);
}

/** (vehicles) Drivable / parked cars (the player's included) traffic must keep clear of (src/npc/vehicles.ts solids). */
export function setNpcSolids(n: NpcSystem, cars: readonly SolidCar[]): void {
  n.traffic.solids = cars;
}
