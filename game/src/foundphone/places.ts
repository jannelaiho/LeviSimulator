import * as THREE from "three";
import { SQUARE_STREET } from "../place/venues";
import type { World } from "../types";
import { PAVING_UP_M } from "../world/looksProps";
import { pointInPolygon } from "../world/util";

const VILLAGE_M = 140;
const OWNER_NEAR_M = 130;
const OWNER_FAR_M = 450;
const WAITS_AT = new Set(["bar", "cafe", "restaurant", "hotel", "shop"]);
const DOOR_RINGS_M = [3.2, 4, 5, 6];
const DOOR_TURNS = 12;
const AHEAD_M = [24, 28, 20, 32];
const AHEAD_TURNS = [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8];
const TO_ROAD_M = [1.2, 2];
const ROAD_TURNS = 8;

const probe = new THREE.Vector3();

export interface At {
  x: number;
  z: number;
}

function free(world: World, x: number, z: number, r: number): boolean {
  probe.set(x, 0, z);
  return !world.collide(probe, r) && !world.isOnRoad(x, z) && !world.keepClear?.hit(x, z, r);
}

export function inVillage(world: World, x: number, z: number): boolean {
  for (const v of world.features.venues) if (Math.hypot(v.door[0] - x, v.door[1] - z) < VILLAGE_M) return true;
  return false;
}

function byRoad(world: World, x: number, z: number): boolean {
  for (const r of TO_ROAD_M)
    for (let i = 0; i < ROAD_TURNS; i++) {
      const a = (i / ROAD_TURNS) * Math.PI * 2;
      if (world.isOnRoad(x + Math.sin(a) * r, z + Math.cos(a) * r)) return true;
    }
  return false;
}

/** Beside a road, a little way ahead of somebody who walks towards `yaw`. */
export function lyingPlace(world: World, x: number, z: number, yaw: number): At | null {
  for (const d of AHEAD_M)
    for (const turn of AHEAD_TURNS)
      for (const step of [0, 1.5, -1.5, 3, -3]) {
        const a = yaw + turn;
        const px = x - Math.sin(a) * d + Math.cos(a) * step;
        const pz = z - Math.cos(a) * d - Math.sin(a) * step;
        if (free(world, px, pz, 0.7) && byRoad(world, px, pz)) return { x: px, z: pz };
      }
  return null;
}

function atDoor(world: World, door: readonly [number, number]): At | null {
  for (const r of DOOR_RINGS_M)
    for (let i = 0; i < DOOR_TURNS; i++) {
      const a = (i / DOOR_TURNS) * Math.PI * 2;
      const x = door[0] + Math.sin(a) * r;
      const z = door[1] + Math.cos(a) * r;
      if (free(world, x, z, 1.2)) return { x, z };
    }
  return null;
}

/** Outside a venue that is a walk away; `r` from 0 to 1 picks among them. */
export function waitingPlace(world: World, x: number, z: number, r: number): At | null {
  const list = world.features.venues.filter((v) => {
    const d = Math.hypot(v.door[0] - x, v.door[1] - z);
    return WAITS_AT.has(v.kind) && d > OWNER_NEAR_M && d < OWNER_FAR_M;
  });
  for (let k = 0; k < list.length; k++) {
    const v = list[(Math.floor(r * list.length) + k) % list.length];
    const at = atDoor(world, v.door);
    if (at) return at;
  }
  return null;
}

export function venueAt(world: World, at: At): string {
  let name = "";
  let best = Number.POSITIVE_INFINITY;
  for (const v of world.features.venues) {
    const d = Math.hypot(v.door[0] - at.x, v.door[1] - at.z);
    if (d < best) (best = d), (name = v.name);
  }
  return name.replace(/\s*\([^)]*\)/g, "");
}

/** The top of the snow or paving as it is drawn. */
export function drawnGround(world: World, { x, z }: At): number {
  const square = world.features.roads.find((r) => r.name === SQUARE_STREET);
  const paved = !!square && pointInPolygon(x, z, square.points);
  return world.heightAt(x, z) + (world.snowBankAt?.(x, z) ?? 0) + (paved ? PAVING_UP_M : 0);
}
