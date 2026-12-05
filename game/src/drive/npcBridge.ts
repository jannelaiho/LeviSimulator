/**
 * Read-only-ish access to NPC traffic and bodies for hijacking and pushing.
 * NpcSystem keeps these private, so this goes through a defensive cast: if the NPC module changes shape,
 * hijacking / pushing silently stops working instead of crashing.
 * TODO(npc): a public API such as npcs.vehicleNear(x, z) / npcs.removeVehicle(v) / npcs.bodies would be nicer.
 */
import type { NpcSystem } from "../npc";
import type { VehicleKind } from "../sim/driveTypes";

export interface NpcCar {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  r: number;
  type: number;
  /** (vehicles) plain cars: body style (8 = pickup, 9 = delivery van) */
  style?: number;
  color?: { getHexString(): string };
  /** (crash) set while it sits there after a collision (src/npc/vehicles.ts NpcWreck) */
  wreck?: { vx: number; vz: number; spin: number; hold: number; towed: boolean; dmg: number } | null;
  /** (sled) snowmobiles: the rider's look (null = thrown off / hauled off: no rider drawn) */
  look?: unknown;
  /** (busfix) scripted vehicle (src/npc/vehicles.ts PropVehicle: the events tour bus): never knocked about; box = [half width, front, rear] */
  fixed?: boolean;
  box?: [number, number, number];
}
export interface NpcBody {
  x: number;
  y: number;
  z: number;
  r: number;
  h: number;
  kind?: string;
  role?: string | null;
}

interface Internals {
  vehicles?: {
    list?: NpcCar[];
    groomers?: NpcCar[];
    police?: NpcCar | null;
    props?: NpcCar[]; // (busfix)
    crashCar?: (c: NpcCar, vx: number, vz: number, spin: number, hold: number, towed: boolean, dmg: number) => void;
  };
  ctx?: { bodies?: NpcBody[] };
}

const inner = (n: NpcSystem) => n as unknown as Internals;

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
  const v = inner(n).vehicles;
  if (!v) return [];
  const out: NpcCar[] = [];
  if (Array.isArray(v.list)) for (const c of v.list) if (c.active) out.push(c);
  if (Array.isArray(v.groomers)) for (const c of v.groomers) if (c.active) out.push(c);
  if (v.police) out.push(v.police);
  if (Array.isArray(v.props)) for (const c of v.props) if (c.active) out.push(c); // (busfix) the events tour bus
  return out;
}

export function npcBodies(n: NpcSystem): NpcBody[] {
  const b = inner(n).ctx?.bodies;
  return Array.isArray(b) ? b : [];
}

/** Take an NPC vehicle off the road (it respawns elsewhere later). */
export function removeNpcCar(c: NpcCar): void {
  c.active = false;
}

/** (crash) Knock an NPC traffic car: slide + spin, hazards for `hold` s, then drive on (or get towed when unseen). */
export function crashNpcCar(n: NpcSystem, c: NpcCar, vx: number, vz: number, spin: number, hold: number, towed: boolean, dmg: number): boolean {
  const v = inner(n).vehicles;
  if (!v || typeof v.crashCar !== "function") return false;
  v.crashCar.call(v, c, vx, vz, spin, hold, towed, dmg);
  return true;
}

/** (vehicles) Drivable / parked cars (the player's included) traffic must keep clear of (src/npc/vehicles.ts solids). */
export function setNpcSolids(n: NpcSystem, cars: readonly { x: number; z: number; yaw: number; kind: string }[]): void {
  const v = inner(n).vehicles as { solids?: unknown } | undefined;
  if (v && "solids" in v) v.solids = cars;
}
