import * as THREE from "three";
import { buildPlaces } from "../events/places";
import { lakeAt } from "../sim/iceField";
import type { World } from "../types";
import type { KeepClear } from "../world/keepClear";
import { MARKET_R } from "../world/marketArea";
import { spotTaken } from "../world/takenSpots";
import { collideThin } from "../world/thinSolids";
import { forestRegistry } from "../world/trees";
import type { PitchGround } from "./molkkyPitch";

export type PitchWorld = World & {
  stats?: { square?: [number, number] };
  keepClear?: KeepClear;
  placement?: { obstacleNear(x: number, z: number, r: number): boolean; nearBuilding(x: number, z: number, margin: number): boolean };
};

const EVENT_SPOT_M = 9;
const MARKET_MARGIN_M = 5;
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
  const square = w.stats?.square;
  const place = live ? null : w.placement;
  return {
    open(x, z, r) {
      if (w.isOnRoad(x, z) || w.pisteAt(x, z) || lakeAt(f, x, z) || w.keepClear?.hit(x, z, r)) return false;
      if (!live && spotTaken(x, z, r)) return false;
      if (!live && square && Math.hypot(x - square[0], z - square[1]) < MARKET_R + MARKET_MARGIN_M) return false;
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
