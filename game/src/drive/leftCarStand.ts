import type { SimState } from "../sim";
import type { SimWorld } from "../sim/types";
import type { VehicleState } from "../sim/driveTypes";
import { isVillageVehicle, makeVehicle, newestLast, VEHICLE_SPECS, vehicleName } from "../sim/vehicle";
import { driveOf, isMoving } from "../sim/vehicleBase";
import { encodeLeft, type LeftCar, type LeftCars } from "./leftCars";

const SHOW_M = 160;
const HIDE_M = 220;

const reportOf = (v: VehicleState): string => encodeLeft(v).slice(1).join();

function place(v: VehicleState, c: LeftCar, w: SimWorld): void {
  v.x = c.x;
  v.z = c.z;
  v.y = w.heightAt(c.x, c.z);
  v.yaw = c.yaw;
  v.vx = v.vz = v.speed = 0;
  v.damage = c.damage;
  v.dent = [...c.dent];
  v.bumper = [...c.bumper];
  v.airbag = c.airbag;
  v.cracked = c.cracked;
  v.flip = c.flip && { ...c.flip };
  if (v.leftBy) v.leftBy.said = c.said;
}

/** Makes my vehicles match what the others left near me. One that I drive, knock or mend becomes mine. */
export function standLeftCars(s: SimState, cars: LeftCars, w: SimWorld, now: number): void {
  const d = driveOf(s);
  const p = s.player;
  const standing = new Set<string>();
  let claimed: VehicleState[] | null = null;
  let drop = false;
  for (const id of cars.lost) {
    if (id === d.current) continue;
    d.vehicles = d.vehicles.filter((v) => v.id !== id || v.propId >= 0 || v.own);
    cars.lost.delete(id);
  }
  for (const v of d.vehicles) {
    const by = v.leftBy;
    if (!by) continue;
    const c = cars.others.get(by.key);
    if (v.id === d.current || isMoving(v) || reportOf(v) !== by.said) {
      cars.take(by, v.id, now);
      v.leftBy = undefined;
      v.entered = true;
      (claimed ??= []).push(v);
    } else if (!c || c.kind !== v.kind || c.color !== v.color || Math.hypot(c.x - p.x, c.z - p.z) > HIDE_M) {
      drop = true;
    } else {
      if (c.said !== by.said) place(v, c, w);
      standing.add(by.key);
    }
  }
  if (claimed) for (const v of claimed) newestLast(d, v);
  if (drop) d.vehicles = d.vehicles.flatMap((v) => (!v.leftBy || standing.has(v.leftBy.key) ? v : (v.leftBy.instead ?? [])));
  for (const [key, c] of cars.others) {
    if (standing.has(key) || Math.hypot(c.x - p.x, c.z - p.z) > SHOW_M) continue;
    const v = makeVehicle(s, c.kind, c.x, c.z, c.yaw, c.color, w, -1, vehicleName(c.kind, c.car));
    // everybody has their own groomer and rental at the same spot: one a friend moved a little takes the place of mine
    const same = d.vehicles.find(
      (o) => o !== v && o.kind === c.kind && o.propId < 0 && !o.entered && !o.leftBy && Math.hypot(o.x - c.x, o.z - c.z) < VEHICLE_SPECS[c.kind].len,
    );
    if (same) d.vehicles = d.vehicles.filter((o) => o !== same);
    v.fixture = isVillageVehicle(c.kind, c.color);
    v.leftBy = { key, said: c.said, instead: same };
    place(v, c, w);
  }
}
