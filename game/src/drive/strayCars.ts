import { type HeardPlayers, senderAway, senderNear } from "../net/heard";
import { PARK_RANGE_CM } from "../net/protocol";
import type { DriveCommand, DriveState, VehicleState } from "../sim/driveTypes";
import { canClear } from "../sim/vehicle";
import { isMoving, VEHICLE_SPECS } from "../sim/vehicleBase";
import { DRAWN_AT_HOME_M, PROP_KIND } from "./propKinds";

const ROAD_M = 4;
const PATH_M = 6;
const WALL_M = 1.2;
const PARKING_M = 10;
const NEAR_M = 120;
/** which way friends look is not known: a left car is shown them this far, a village car from anywhere */
const FRIEND_M = 220;
const FRIEND_SHARED_M = 400;
const HOME_M = 1;
const BAY_FREE_M = 5;
const PROBE_M = 1.15;
const PROBE_STEP_M = 0.9;

export interface StrayPlace {
  carRoadEdge(x: number, z: number): number;
  pathEdge(x: number, z: number): number;
  nearBuilding(x: number, z: number, margin: number): boolean;
}

type Spot = { x: number; z: number };
type Home = Spot & { yaw: number; kind: string };
export type SpareBay = Spot & { yaw: number };
export const LEFT_CAR = -1;

const PARKED: ReadonlySet<string> = new Set(["car", "van", "pickup", "mound"]);
const apart = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);

/** By a footpath or with its side against a house, away from every road for cars and from where the village parks. */
export function outOfPlace(v: Pick<VehicleState, "x" | "z" | "yaw" | "kind">, homes: readonly Home[], place: StrayPlace): boolean {
  if (place.carRoadEdge(v.x, v.z) <= ROAD_M) return false;
  const reach = VEHICLE_SPECS[v.kind].len / 2 - 0.3;
  let bad = false;
  for (let k = -1; k <= 1 && !bad; k++) {
    const x = v.x - Math.sin(v.yaw) * reach * k;
    const z = v.z - Math.cos(v.yaw) * reach * k;
    bad = place.pathEdge(x, z) < PATH_M || place.nearBuilding(x, z, WALL_M);
  }
  return bad && !homes.some((h) => PARKED.has(h.kind) && apart(h, v) < PARKING_M);
}

/** `shared`: a car that anybody's game may move, so one who is indoors, or not placed yet, may have just left it there. */
export function friendMaySee(players: HeardPlayers, x: number, z: number, shared: boolean): boolean {
  for (const id of players.keys()) if (shared ? !senderAway(players, id, x, z, FRIEND_SHARED_M) : senderNear(players, id, x, z, FRIEND_M)) return true;
  return false;
}

/**
 * What the room says stands somewhere without my game having put it up. A friend's left car and a friend's own snowmobile come as `LEFT_CAR`;
 * only the left car may still be cleared away by its owner's game, the snowmobile stays.
 */
export function carsHeard(
  left: () => Iterable<Spot>,
  sleds: () => Iterable<Spot>,
  parked: () => Pick<StrayEyes, "heardAt"> | null | undefined,
): Pick<StrayEyes, "heardAt" | "leftAt"> {
  const among = (cars: Iterable<Spot>, x: number, z: number, m: number, but: (propId: number, x: number, z: number) => boolean): boolean => {
    for (const c of cars) if (Math.hypot(c.x - x, c.z - z) < m && !but(LEFT_CAR, c.x, c.z)) return true;
    return false;
  };
  const leftAt: StrayEyes["leftAt"] = (x, z, m, but) => among(left(), x, z, m, but);
  return { leftAt, heardAt: (x, z, m, but) => leftAt(x, z, m, but) || among(sleds(), x, z, m, but) || !!parked()?.heardAt(x, z, m, but) };
}

export interface StrayEyes {
  /** out of my view */
  hidden(x: number, z: number): boolean;
  friendMaySee(x: number, z: number, shared: boolean): boolean;
  /** a car that my game has not put up yet stands about there, `but` for those it may ignore; a friend's left car comes as `LEFT_CAR` */
  heardAt(x: number, z: number, m: number, but: (propId: number, x: number, z: number) => boolean): boolean;
  /** the same for a friend's left car alone: only its owner's game knows whether it stays */
  leftAt(x: number, z: number, m: number, but: (propId: number, x: number, z: number) => boolean): boolean;
  /** the room has yet to hear from me where I left it */
  unreported(propId: number): boolean;
  /** where a car that my game has not put up yet stands still */
  restsAt(propId: number): (Spot & { yaw: number }) | null;
  /** something solid of the world reaches into this circle */
  solidAt(x: number, z: number, r: number): boolean;
}

/**
 * The next car to clear away, when nobody can see it go or come back to its own place, or to the nearest one left free by a car that stands elsewhere.
 * A car from traffic goes also when it keeps a stray village car out of its place, and of two cars given one place the later one moves on.
 * When every place is in use the car goes to the nearest of `spares`, the places by the parking roads where the village parks nothing,
 * far enough from its own place that no game draws it there, inside what stands in it.
 */
export function strayToClear(
  d: DriveState,
  me: Spot,
  homes: readonly Home[],
  place: StrayPlace,
  eyes: StrayEyes,
  spares: readonly SpareBay[] = [],
): Extract<DriveCommand, { a: "clearStray" }> | null {
  const unseen = (o: Spot, shared: boolean): boolean => apart(o, me) > NEAR_M && eyes.hidden(o.x, o.z) && !eyes.friendMaySee(o.x, o.z, shared);
  const restsAway = (id: number, bay: Spot): boolean => {
    const at = eyes.restsAt(id);
    return !!at && apart(at, bay) > BAY_FREE_M;
  };
  const waitsFor = (id: number, bay: Home): boolean => {
    const own = d.vehicles.find((o) => o.propId === id);
    if (own)
      return (
        own.id !== d.current && !isMoving(own) && canClear(own, d) && apart(own, bay) > BAY_FREE_M && !eyes.unreported(id) && outOfPlace(own, homes, place)
      );
    const at = eyes.restsAt(id);
    const kind = PROP_KIND[bay.kind];
    return !!at && !!kind && apart(at, bay) > BAY_FREE_M && outOfPlace({ x: at.x, z: at.z, yaw: at.yaw, kind }, homes, place);
  };
  const inAnother = (o: Spot, bay: Spot): boolean =>
    homes.some((h) => h !== bay && PARKED.has(h.kind) && apart(h, o) < HOME_M) || spares.some((h) => h !== bay && apart(h, o) < HOME_M);
  const goes = (o: VehicleState): boolean => o.propId < 0 && !o.leftBy && !isMoving(o) && canClear(o, d);
  const keepsOut = (v: VehicleState): boolean =>
    homes.some(
      (bay, id) =>
        PARKED.has(bay.kind) &&
        apart(bay, v) < BAY_FREE_M &&
        !inAnother(v, bay) &&
        waitsFor(id, bay) &&
        !d.vehicles.some((o) => o.propId !== id && apart(o, bay) < BAY_FREE_M && !goes(o) && !inAnother(o, bay)) &&
        !eyes.heardAt(bay.x, bay.z, BAY_FREE_M, (propId, x, z) => propId === id || inAnother({ x, z }, bay)),
    );
  const doubled = (v: VehicleState): boolean => {
    const id = homes.findIndex((bay, i) => i !== v.propId && PARKED.has(bay.kind) && apart(bay, v) < HOME_M);
    const bay = id < 0 ? spares.find((h) => apart(h, v) < HOME_M) : homes[id];
    if (!bay) return false;
    const first = (propId: number): boolean => propId === id || propId < v.propId;
    return (
      d.vehicles.some((o) => o !== v && !isMoving(o) && apart(o, bay) < HOME_M && first(o.propId)) ||
      eyes.heardAt(bay.x, bay.z, HOME_M, (propId) => !first(propId))
    );
  };
  const fitsAt = (bay: SpareBay, kind: VehicleState["kind"]): boolean => {
    if (outOfPlace({ x: bay.x, z: bay.z, yaw: bay.yaw + Math.PI, kind }, homes, place)) return false;
    for (let k = -2; k <= 2; k++)
      if (eyes.solidAt(bay.x + Math.sin(bay.yaw) * PROBE_STEP_M * k, bay.z + Math.cos(bay.yaw) * PROBE_STEP_M * k, PROBE_M)) return false;
    return true;
  };
  for (const v of d.vehicles) {
    const shared = v.propId >= 0;
    if (v.leftBy || isMoving(v) || !canClear(v, d) || !unseen(v, shared)) continue;
    if (!shared) {
      if (outOfPlace(v, homes, place) || keepsOut(v)) return { a: "clearStray", id: v.id };
      continue;
    }
    const home = homes[v.propId];
    if (!home || apart(home, v) < HOME_M || !unseen(home, true) || eyes.unreported(v.propId)) continue;
    let known: boolean | undefined;
    const stray = (): boolean => (known ??= outOfPlace(v, homes, place) || doubled(v));
    const told = (bay: Spot): boolean => Math.min(apart(bay, me), apart(v, me)) * 100 <= PARK_RANGE_CM - 1000;
    // the next bays are closer than a car is long
    const empty = (bay: Spot): boolean => {
      const fine = (propId: number, x: number, z: number): boolean => propId === v.propId || inAnother({ x, z }, bay);
      return !d.vehicles.some((o) => apart(o, bay) < BAY_FREE_M && !fine(o.propId, o.x, o.z)) && !eyes.heardAt(bay.x, bay.z, BAY_FREE_M, fine);
    };
    let to: SpareBay | null = home;
    if (!empty(home)) {
      if (!stray()) continue;
      to = null;
      let near = Infinity;
      for (let id = 0; id < homes.length; id++) {
        const bay = homes[id];
        const dist = apart(bay, home);
        if (id === v.propId || bay.kind !== home.kind || dist >= near) continue;
        const own = d.vehicles.find((o) => o.propId === id);
        const away = own
          ? own.id !== d.current && !own.impounded && !isMoving(own) && apart(own, bay) > BAY_FREE_M && !eyes.unreported(id)
          : restsAway(id, bay);
        if (!away || !unseen(bay, true) || !told(bay) || !empty(bay)) continue;
        to = bay;
        near = dist;
      }
      const mayGo = (o: VehicleState): boolean => apart(o, home) < BAY_FREE_M && goes(o) && keepsOut(o);
      if (!to && !d.vehicles.some(mayGo) && !eyes.leftAt(home.x, home.z, BAY_FREE_M, (_, x, z) => inAnother({ x, z }, home)))
        for (const bay of spares) {
          const dist = apart(bay, home);
          if (dist <= DRAWN_AT_HOME_M || dist >= near || !unseen(bay, true) || !told(bay) || !empty(bay) || !fitsAt(bay, v.kind)) continue;
          to = bay;
          near = dist;
        }
    }
    if (to && told(to) && stray()) return { a: "clearStray", id: v.id, home: { x: to.x, z: to.z, yaw: to.yaw + Math.PI } };
  }
  return null;
}
