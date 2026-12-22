import { TIME_SCALE } from "../sim/timeScale";
import { hash01 } from "../npc/rng";
import type { BurstKind, Launch } from "./fireworks";

type Pt = [number, number];

export interface ShowSites {
  main: [number, number][];
  village: [number, number, number];
}

const COUNT_S = 10;
const SIGN_BEFORE_MIN = 30;
const SIGN_AFTER_MIN = 30;
const CROWD = 30;
const CROWD_FROM_MIN = 60;
const CROWD_FULL_MIN = 15;
const CROWD_UNTIL_MIN = 90;
const CROWD_LEAVES_MIN = 10;
const SIGN_FROM_SQUARE_M = 60;
const SLOPE_SITES = [
  { along: 0.55, aside: -70 },
  { along: 0.45, aside: 70 },
];

export const FINALE_S = 110;
export const SHOW_S = 150;

const GREETING = -1;
const MINUTES = 100;

/** What the sign shows, as a number so that asking every frame allocates nothing: 0 is an empty sign. */
export function signStep(toMidMin: number): number {
  if (toMidMin > SIGN_BEFORE_MIN || toMidMin <= -SIGN_AFTER_MIN) return 0;
  if (toMidMin <= 0) return GREETING;
  const seconds = toMidMin / TIME_SCALE;
  return seconds <= COUNT_S ? Math.ceil(seconds) : MINUTES + Math.ceil(toMidMin);
}

export function signText(step: number, month: number, year: number): string {
  if (step === 0) return "";
  if (step === GREETING) return `HYVÄÄ UUTTA VUOTTA ${month === 12 ? year + 1 : year}!`;
  return step > MINUTES ? `NEW YEAR IN ${step - MINUTES} MIN` : String(step);
}

export function crowdSize(toMidMin: number): number {
  const arrive = (CROWD_FROM_MIN - toMidMin) / (CROWD_FROM_MIN - CROWD_FULL_MIN);
  const leave = (CROWD_UNTIL_MIN + toMidMin) / CROWD_LEAVES_MIN;
  return Math.round(CROWD * Math.max(0, Math.min(1, arrive, leave)));
}

/** The camera cannot look up further than about 45 degrees, so the shells go up from the slope and not beside the square. */
export function showSites(square: Pt, slopeAt: (along: number) => Pt): ShowSites {
  const main = SLOPE_SITES.map(({ along, aside }): Pt => {
    const [x, z] = slopeAt(along);
    const dx = x - square[0],
      dz = z - square[1];
    const d = Math.hypot(dx, dz) || 1;
    return [x - (dz / d) * aside, z + (dx / d) * aside];
  });
  return { main, village: [square[0], square[1], 320] };
}

export function signSpot(square: Pt, sites: ShowSites): Pt {
  const [a, b] = sites.main;
  const dx = (a[0] + b[0]) / 2 - square[0],
    dz = (a[1] + b[1]) / 2 - square[1];
  const d = Math.hypot(dx, dz) || 1;
  return [square[0] + (dx / d) * SIGN_FROM_SQUARE_M, square[1] + (dz / d) * SIGN_FROM_SQUARE_M];
}

const KINDS: BurstKind[] = ["peony", "peony", "chrys", "willow", "ring", "palm", "crossette", "strobe", "peony", "chrys"];

export function midnightShow(day: number, S: ShowSites, big = false): Launch[] {
  const T0 = day * 1440;
  const out: Launch[] = [];
  const h = (a: number, b: number) => hash01(day * 977 + a, b, 0x4e7);
  const [vx, vz, vr] = S.village;
  for (let j = -150; j < 200; j++) {
    const p = j < -30 ? 0.12 : j < 0 ? 0.22 : j < 40 ? 0.45 : 0.18 * Math.exp(-(j - 40) / 120);
    if (h(j, 1) < p) {
      const a = h(j, 2) * Math.PI * 2,
        r = vr * Math.sqrt(h(j, 3));
      out.push({
        t: T0 + (j + h(j, 4)) * TIME_SCALE,
        x: vx + Math.cos(a) * r,
        z: vz + Math.sin(a) * r,
        kind: "small",
        size: 0,
        seed: day * 100003 + j + 7000,
        rocket: true,
      });
    }
  }
  const site = (i: number) => S.main[i % S.main.length];
  let i = 0;
  const add = (t: number, sz: number) => {
    const s = site(i);
    const k = KINDS[Math.floor(h(i, 10) * KINDS.length)];
    out.push({
      t: T0 + t * TIME_SCALE,
      x: s[0] + (h(i, 11) - 0.5) * 24,
      z: s[1] + (h(i, 12) - 0.5) * 24,
      kind: k,
      size: sz,
      seed: day * 100003 + i,
      rocket: false,
    });
    i++;
  };
  for (let q = 0; q < 5; q++) add(q * 0.12, 1);
  let t = 2;
  while (t < FINALE_S) {
    add(t, h(i, 13) < 0.25 ? 2 : 1);
    if (h(i, 14) < 0.3 || big) add(t + 0.25, 1);
    t += (big ? 0.7 : 1.2) + h(i, 15) * 1.4;
  }
  while (t < SHOW_S) {
    add(t, h(i, 16) < 0.4 ? 2 : 1);
    t += (big ? 0.12 : 0.17) + h(i, 17) * 0.2;
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}
