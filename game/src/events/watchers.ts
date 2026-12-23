import { touchesSolidOf } from "../world/thinSolids";
import { MARKET_SOLIDS } from "../season/marketSolids";

const ROOM_M = 0.45;
const APART_M = 0.8;
const STEP_M = 0.5;

const inMarket = (x: number, z: number): boolean => touchesSolidOf(MARKET_SOLIDS, x, z, ROOM_M);

export interface WatcherPlace {
  ang: number;
  r: number;
  x: number;
  z: number;
  settled: boolean;
}

const nearOther = (places: readonly WatcherPlace[], k: number, x: number, z: number): boolean => {
  for (let j = 0; j < k; j++) {
    const o = places[j];
    if (o.settled && (o.x - x) ** 2 + (o.z - z) ** 2 < APART_M ** 2) return true;
  }
  return false;
};

/** Where the first `k` watchers stand on their ring. `inTheWay` tells of what else nobody may be moved into when the market takes their own place. */
export function watcherPlaces(
  watchers: readonly { seed: number }[],
  k: number,
  cx: number,
  cz: number,
  rIn: number,
  inTheWay: (x: number, z: number, r: number) => boolean,
  out: WatcherPlace[],
): void {
  for (let i = 0; i < k; i++) {
    const p = (out[i] ??= { ang: 0, r: 0, x: 0, z: 0, settled: false });
    const { seed } = watchers[i];
    p.ang = (i / k) * Math.PI * 2 + seed;
    p.r = rIn + ((seed * 7.3) % 1) * (rIn * 0.5);
    p.x = cx + Math.cos(p.ang) * p.r;
    p.z = cz + Math.sin(p.ang) * p.r;
    p.settled = !inMarket(p.x, p.z);
  }
  for (let i = 0; i < k; i++) {
    const p = out[i];
    if (p.settled) continue;
    const own = p.ang;
    const step = STEP_M / p.r;
    for (let n = 1; n * step < Math.PI * 2; n++) {
      const a = own + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * step;
      const x = cx + Math.cos(a) * p.r,
        z = cz + Math.sin(a) * p.r;
      if (inMarket(x, z) || inTheWay(x, z, ROOM_M) || nearOther(out, k, x, z)) continue;
      p.ang = a;
      p.x = x;
      p.z = z;
      break;
    }
    p.settled = true;
  }
}
