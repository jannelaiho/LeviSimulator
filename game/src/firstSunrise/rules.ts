import { hash01 } from "../npc/rng";
import { coatOf } from "../sim/coat";
import { TIME_SCALE } from "../sim/timeScale";
import type { SimState } from "../sim/types";

export const START_H = 11;
export const END_H = 14;
export const LEAD_MIN = 90;
export const COFFEE_REACH_M = 2.8;
export const SEEN_WITHIN_M = 60;
export const SEEN_AFTER_S = 3;
const WALK_MPS = 1.25;
const SETTLED_BEFORE_MIN = 6;
const LINGER_MIN = 8;
const LEAVE_APART_MIN = 1.5;
const GAP_M = 1.7;
const ROW_M = 2.1;
const HALF_WIDTH_M = 9;

export interface Pt {
  x: number;
  z: number;
}

export interface Route {
  x: number[];
  z: number[];
  length: number[];
  total: number;
}

export interface Climber extends Pt {
  route: Route;
  leaves: number;
  returns: number;
}

export const WALK = { absent: 0, up: 1, there: 2, down: 3 } as const;
export type Walk = (typeof WALK)[keyof typeof WALK];

export interface Step extends Pt {
  walk: Walk;
  yaw: number;
}

export const newStep = (): Step => ({ x: 0, z: 0, yaw: 0, walk: WALK.absent });

export function route(points: readonly Pt[]): Route {
  const length = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.z - points[i].z));
  return { x: points.map((p) => p.x), z: points.map((p) => p.z), length, total: length.reduce((a, b) => a + b, 0) };
}

export const walkMinutes = (metres: number): number => (metres / WALK_MPS) * TIME_SCALE;

/** Rows of people looking south, nobody closer than an arm's length and nobody inside a thing. */
export function viewSpots(centre: Pt, count: number, free: (x: number, z: number) => boolean): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 400 && out.length < count; i++) {
    const row = Math.floor(hash01(i, 1, 0x51) * 4);
    const x = centre.x + (hash01(i, 2, 0x51) * 2 - 1) * HALF_WIDTH_M;
    const z = centre.z + (1.5 - row) * ROW_M + (hash01(i, 3, 0x51) - 0.5);
    if (free(x, z) && out.every((p) => Math.hypot(p.x - x, p.z - z) >= GAP_M)) out.push({ x, z });
  }
  return out;
}

/** Times are minutes of the day. The first one up makes the coffee and is the last to leave. */
export function climbers(spots: readonly Pt[], way: readonly Pt[], rises: number, sets: number): Climber[] {
  const first = START_H * 60;
  return spots.map((spot, i) => {
    const r = route([...way, spot]);
    const latest = rises - SETTLED_BEFORE_MIN - walkMinutes(r.total);
    const leaves = first + (Math.max(0, latest - first) * i) / Math.max(1, spots.length - 1);
    return { x: spot.x, z: spot.z, route: r, leaves, returns: sets + LINGER_MIN + LEAVE_APART_MIN * (i === 0 ? spots.length : i - 1) };
  });
}

function along(r: Route, metres: number, back: boolean, out: Step): void {
  let left = Math.min(r.total, Math.max(0, metres));
  let i = 0;
  while (i < r.length.length - 1 && left > r.length[i]) left -= r.length[i++];
  const k = r.length[i] > 0 ? left / r.length[i] : 0;
  const dx = r.x[i + 1] - r.x[i];
  const dz = r.z[i + 1] - r.z[i];
  out.x = r.x[i] + dx * k;
  out.z = r.z[i] + dz * k;
  out.yaw = back ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
}

export function whereIs(c: Climber, minute: number, out: Step): Step {
  const need = walkMinutes(c.route.total);
  if (minute < c.leaves || minute >= c.returns + need) out.walk = WALK.absent;
  else if (minute < c.leaves + need) {
    out.walk = WALK.up;
    along(c.route, ((minute - c.leaves) / need) * c.route.total, false, out);
  } else if (minute < c.returns) {
    out.walk = WALK.there;
    out.x = c.x;
    out.z = c.z;
    out.yaw = Math.PI;
  } else {
    out.walk = WALK.down;
    along(c.route, (1 - (minute - c.returns) / need) * c.route.total, true, out);
  }
  return out;
}

export function drinkCoffee(s: SimState): void {
  const coat = coatOf(s);
  coat.chill = Math.max(0, coat.chill - 40);
  s.stats.energy = Math.min(100, s.stats.energy + 10);
  s.stats.fun += 1;
}

export const LINES = {
  wait: [
    '"Three weeks. I have forgotten which eye I close."',
    '"Last year it was cloudy. We clapped anyway."',
    '"It is coming from the south. Everything from the south is late."',
    '"I brought sunglasses. My wife laughed. We will see who laughs."',
  ],
  edge: ['"There."', '"No niin."', '"THERE! IT IS THERE! HELLO!"', '"Hats off. No, on. It is minus fifteen."'],
  up: [
    '"Warm. I think. No. But nearly."',
    '"Do not look straight at it. Fine, look a little."',
    '"Yes, boss. Very ill. That? That is the doctors cheering."',
    '"It is smaller than I remember."',
  ],
  gone: ['"That was it. Same time tomorrow, a bit longer."', '"Best summer so far."', '"Now it is only winter until May."'],
  northWait: '"I came early. Best seat. Nobody is in front of me."',
  northAfter: '"Was it good? I could see it on your faces."',
  coffee: "Coffee from a pot that was last washed by accident. There is a birch twig in it. It is the best coffee on the fell.",
  excuse: 'You saw the sun. Someone writes you a note: "Late because of the sun." Everybody signs. It should work once, on the right officer.',
} as const;
