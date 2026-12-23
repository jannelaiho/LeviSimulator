const ROOM_M = 0.45;
const APART_M = 0.8;
const STEP_M = 0.5;
const WALK_ROOM_M = 0.35;
const WALK_STEP_M = 0.3;
const HEMMED_IN_MOVE_M = 4;
const WALK_IN_FROM = [
  0.3, 0.15, 0.45, 0, 0.6, -0.15, 0.75, -0.3, 0.9, -0.45, 1.05, -0.6, 1.2, -0.75, 1.35, -0.9, 1.5, -1.05, -1.2, -1.35, -1.5, 1.8, -1.8, 2.1, -2.1, 2.4, -2.4,
  2.7, -2.7, 3,
];

/** Whether somebody who needs `r` metres of room would touch something solid here. */
export type Solid = (x: number, z: number, r: number) => boolean;

export interface Stand {
  ang: number;
  r: number;
  x: number;
  z: number;
}

export interface WatcherPlace extends Stand {
  /** where they walk in from */
  fromX: number;
  fromZ: number;
}

const isNear = (o: Stand, x: number, z: number): boolean => (o.x - x) ** 2 + (o.z - z) ** 2 < APART_M ** 2;

/** Moves `p` round the centre to the nearest spot that `fits`, at most `far` metres along the ring. */
function moveRound(p: Stand, cx: number, cz: number, far: number, fits: (x: number, z: number, ang: number) => boolean): void {
  const step = STEP_M / p.r;
  const most = Math.min(Math.PI, far / p.r);
  for (let n = 1; Math.ceil(n / 2) * step <= most; n++) {
    const ang = p.ang + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * step;
    const x = cx + Math.cos(ang) * p.r,
      z = cz + Math.sin(ang) * p.r;
    if (!fits(x, z, ang)) continue;
    p.ang = ang;
    p.x = x;
    p.z = z;
    return;
  }
}

/** Moves everybody who stands in something solid round the centre to the nearest free spot. */
export function standClear(places: readonly Stand[], cx: number, cz: number, solid: Solid): void {
  const moving = new Set(places.filter((p) => solid(p.x, p.z, ROOM_M)));
  for (const p of moving) {
    moveRound(p, cx, cz, Infinity, (x, z) => !solid(x, z, ROOM_M) && !places.some((o) => !moving.has(o) && isNear(o, x, z)));
    moving.delete(p);
  }
}

function solidOnTheWay(x0: number, z0: number, x1: number, z1: number, solid: Solid): number {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / WALK_STEP_M);
  let hits = 0;
  for (let i = 0; i < n; i++) if (solid(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, WALK_ROOM_M)) hits++;
  return hits;
}

/** Chooses where `p` walks in from to stand at x, z. False when something solid is in the way from everywhere. */
function walkIn(p: WatcherPlace, x: number, z: number, ang: number, cx: number, cz: number, rOut: number, solid: Solid): boolean {
  let least = Infinity;
  for (const off of WALK_IN_FROM) {
    const fromX = cx + Math.cos(ang + off) * rOut,
      fromZ = cz + Math.sin(ang + off) * rOut;
    const hits = solidOnTheWay(fromX, fromZ, x, z, solid);
    if (hits >= least) continue;
    least = hits;
    p.fromX = fromX;
    p.fromZ = fromZ;
    if (!hits) return true;
  }
  return false;
}

/** Where the watchers of a show stand on their ring, and where each walks in from. */
export function watcherPlaces(watchers: readonly { seed: number }[], cx: number, cz: number, rIn: number, rOut: number, solid: Solid): WatcherPlace[] {
  const places = watchers.map(({ seed }, i): WatcherPlace => {
    const ang = (i / watchers.length) * Math.PI * 2 + seed;
    const r = rIn + ((seed * 7.3) % 1) * (rIn * 0.5);
    return { ang, r, x: cx + Math.cos(ang) * r, z: cz + Math.sin(ang) * r, fromX: 0, fromZ: 0 };
  });
  standClear(places, cx, cz, solid);
  for (const p of places) {
    if (walkIn(p, p.x, p.z, p.ang, cx, cz, rOut, solid)) continue;
    const { fromX, fromZ, ang: own } = p;
    moveRound(
      p,
      cx,
      cz,
      HEMMED_IN_MOVE_M,
      (x, z, ang) => !solid(x, z, ROOM_M) && !places.some((o) => o !== p && isNear(o, x, z)) && walkIn(p, x, z, ang, cx, cz, rOut, solid),
    );
    if (p.ang !== own) continue;
    p.fromX = fromX;
    p.fromZ = fromZ;
  }
  return places;
}
