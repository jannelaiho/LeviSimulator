/**
 * The world as the mölkky pitch sees it (molkkyPitch.ts PitchGround): roads, pistes, lakes, doors and event spots
 * rule a pitch out; props, poles, signs, trees and snow banks are in the way of it, its pins and its mölkky.
 * Placing the pitch counts only what stands for good (the same on every client and every graphics tier), including
 * the ground later placers took (world/takenSpots.ts); a game in progress also meets what is there right now (event
 * stalls, a knocked-over sign where it lies).
 */
import * as THREE from "three";
import { buildPlaces } from "../events/places";
import { lakeAt } from "../sim/iceField";
import type { World } from "../types";
import type { KeepClear } from "../world/keepClear";
import { spotTaken } from "../world/takenSpots";
import { collideThin } from "../world/thinSolids";
import { forestRegistry } from "../world/trees";
import type { PitchGround } from "./molkkyPitch";

export type PitchWorld = World & {
  stats?: { square?: [number, number] };
  keepClear?: KeepClear;
  placement?: { obstacleNear(x: number, z: number, r: number): boolean; nearBuilding(x: number, z: number, margin: number): boolean };
};

/** Metres kept from the square's event spots (Santa's sleigh, snow-sculpture plots, hotel doors, the betting stand). */
const EVENT_SPOT_M = 9;
const BANK_M = 0.08;

const _p = new THREE.Vector3();

function eventSpots(w: World): number[] {
  try {
    const pl = buildPlaces(w);
    const out: number[] = [];
    for (const p of [pl.santa, ...pl.sculptures, ...pl.hotels, pl.field.stand, ...(pl.karaoke ? [pl.karaoke.door] : [])]) out.push(p[0], p[1]);
    return out;
  } catch (e) {
    console.warn("[molkky] no event places", e);
    return [];
  }
}

export function pitchGround(w: PitchWorld, live: boolean): PitchGround {
  const spots = live ? [] : eventSpots(w);
  const f = w.features;
  const place = live ? null : w.placement;
  return {
    open(x, z, r) {
      if (w.isOnRoad(x, z) || w.pisteAt(x, z) || lakeAt(f, x, z) || w.keepClear?.hit(x, z, r)) return false;
      if (!live && spotTaken(x, z, r)) return false;
      for (let i = 0; i < spots.length; i += 2) {
        const dx = spots[i] - x,
          dz = spots[i + 1] - z;
        if (dx * dx + dz * dz < EVENT_SPOT_M * EVENT_SPOT_M) return false;
      }
      if (place) return !place.obstacleNear(x, z, r) && !place.nearBuilding(x, z, r);
      _p.set(x, 0, z);
      return !w.collide(_p, r);
    },
    free(x, z, r) {
      if (live) {
        _p.set(x, 0, z);
        if (w.collide(_p, r)) return false;
      }
      _p.set(x, 0, z);
      if (collideThin(_p, r)) return false;
      if ((w.snowBankAt?.(x, z) ?? 0) > BANK_M) return false;
      return !forestRegistry.current?.treeBaseNear(x, z, r, !live);
    },
    height: (x, z) => w.heightAt(x, z),
  };
}
