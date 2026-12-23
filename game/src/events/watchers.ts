import { touchesSolidOf } from "../world/thinSolids";
import { MARKET_SOLIDS } from "../season/marketSolids";

const ROOM_M = 0.45;
const STEP_M = 0.5;

const inMarket = (x: number, z: number): boolean => touchesSolidOf(MARKET_SOLIDS, x, z, ROOM_M);

export interface WatcherPlace {
  ang: number;
  r: number;
}

/** `inTheWay` tells of what else nobody may be moved into when the market takes their own place on the ring. */
export function watcherPlace(
  i: number,
  k: number,
  seed: number,
  cx: number,
  cz: number,
  rIn: number,
  inTheWay: (x: number, z: number, r: number) => boolean,
  out: WatcherPlace,
): WatcherPlace {
  const ang = (i / k) * Math.PI * 2 + seed;
  const r = rIn + ((seed * 7.3) % 1) * (rIn * 0.5);
  out.ang = ang;
  out.r = r;
  if (!inMarket(cx + Math.cos(ang) * r, cz + Math.sin(ang) * r)) return out;
  const step = STEP_M / r;
  for (let n = 1; n * step < Math.PI * 2; n++) {
    const a = ang + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * step;
    const x = cx + Math.cos(a) * r,
      z = cz + Math.sin(a) * r;
    if (inMarket(x, z) || inTheWay(x, z, ROOM_M)) continue;
    out.ang = a;
    break;
  }
  return out;
}
