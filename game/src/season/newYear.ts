import { TIME_SCALE } from "../sim/timeScale";
import { hash01 } from "../npc/rng";
import { type Solid, type Stand, standClear } from "../events/watchers";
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
const CROWD_NEAREST_M = 4;
const CROWD_SPREAD_M = 12;
const CROWD_FROM_MIN = 60;
const CROWD_FULL_MIN = 15;
const CROWD_UNTIL_MIN = 90;
const CROWD_LEAVES_MIN = 10;
const REAL_CROWD_FROM_MIN = 10;
const REAL_CROWD_UNTIL_MIN = 20;
const REAL_CROWD_MOVES_MIN = 3;
const SIGN_VIEW_HALF_M = 12;
const SIGN_FROM_SQUARE_M = 60;
const SLOPE_SITES = [
  { along: 0.55, aside: -70 },
  { along: 0.45, aside: 70 },
];

export const FINALE_S = 110;
export const SHOW_S = 150;

/** Longer than a card that opens by itself stays. */
const CARD_AWAY_MIN = 10;
const LAST_SPARKS_MIN = 3;

/** From the countdown to the end of the show nothing opens by itself over the sky. `realMin` is the time to the real New Year, null when it is not near. */
export function skyTaken(now: number, realMin: number | null): boolean {
  if (realMin !== null) return true;
  const toMid = Math.round(now / 1440) * 1440 - now;
  return toMid <= SIGN_BEFORE_MIN + CARD_AWAY_MIN && toMid > -(SHOW_S * TIME_SCALE + LAST_SPARKS_MIN);
}

const LOOK_BEFORE_S = 30;
const LAST_SHELL_S = 8;

/** The shells of a New Year are in the air, or its countdown is about to begin. */
export function shellsUp(now: number, realMin: number | null): boolean {
  if (realMin !== null) return realMin * 60 <= LOOK_BEFORE_S;
  const toMidS = (Math.round(now / 1440) * 1440 - now) / TIME_SCALE;
  return toMidS <= LOOK_BEFORE_S && toMidS > -(SHOW_S + LAST_SHELL_S);
}

/** For so long after the real midnight an arriving player is still greeted. */
export const GREET_REAL_MIN = 5;
const GREETING_LEAD_S = 5;
const GREETING_READ_S = 6;

/** Other news of the new day waits until the greeting has been read. `toldMin` is `realMin` when the greeting was told, null before that. */
export function greetingFirst(realMin: number | null, toldMin: number | null): boolean {
  if (realMin === null || realMin * 60 > GREETING_LEAD_S) return false;
  return toldMin === null ? realMin > -GREET_REAL_MIN : (toldMin - realMin) * 60 < GREETING_READ_S;
}

const REAL_HUSH_MIN = 5;
/** about 12 dB down */
const MIDNIGHT_MUSIC = 0.25;

/** The share of its own level a room plays its music at: turned down from the countdown to the last shell, so that the bangs outside are heard through the wall. On the real night that is until the game's own midnight show is over. */
export function roomMusicAt(now: number, realMin: number | null): number {
  if (realMin !== null && realMin * 60 <= COUNT_S && realMin > -REAL_HUSH_MIN) return MIDNIGHT_MUSIC;
  const toMidS = (Math.round(now / 1440) * 1440 - now) / TIME_SCALE;
  return toMidS <= COUNT_S && toMidS > -(SHOW_S + LAST_SHELL_S) ? MIDNIGHT_MUSIC : 1;
}

const GREETING = -1;
const MINUTES = 100;

/** What the sign shows, as a number so that asking every frame allocates nothing: 0 is an empty sign. `shownMin` is the time left on the clock that the sign follows. */
export function signStep(toMidMin: number, shownMin = toMidMin): number {
  if (shownMin > SIGN_BEFORE_MIN || shownMin <= -SIGN_AFTER_MIN) return 0;
  if (toMidMin <= 0) return GREETING;
  const seconds = toMidMin / TIME_SCALE;
  return seconds <= COUNT_S ? Math.ceil(seconds) : MINUTES + Math.ceil(shownMin);
}

export function signText(step: number, month: number, year: number): string {
  if (step === 0) return "";
  if (step === GREETING) return `HYVÄÄ UUTTA\nVUOTTA ${month === 12 ? year + 1 : year}!`;
  return step > MINUTES ? `NEW YEAR IN\n${step - MINUTES} MIN` : String(step);
}

export function crowdSize(toMidMin: number): number {
  const arrive = (CROWD_FROM_MIN - toMidMin) / (CROWD_FROM_MIN - CROWD_FULL_MIN);
  const leave = (CROWD_UNTIL_MIN + toMidMin) / CROWD_LEAVES_MIN;
  return Math.round(CROWD * Math.max(0, Math.min(1, arrive, leave)));
}

/** The same at the real New Year, in real minutes. */
export function realCrowdSize(toMidMin: number): number {
  const arrive = (REAL_CROWD_FROM_MIN - toMidMin) / REAL_CROWD_MOVES_MIN;
  const leave = (REAL_CROWD_UNTIL_MIN + toMidMin) / REAL_CROWD_MOVES_MIN;
  return Math.round(CROWD * Math.max(0, Math.min(1, arrive, leave)));
}

export function crowdPlaces([cx, cz]: Pt, solid: Solid): Stand[] {
  const places = Array.from({ length: CROWD }, (_, i): Stand => {
    const ang = hash01(i, 1, 9) * Math.PI * 2;
    const r = CROWD_NEAREST_M + CROWD_SPREAD_M * Math.sqrt(hash01(i, 2, 9));
    return { ang, r, x: cx + Math.cos(ang) * r, z: cz + Math.sin(ang) * r };
  });
  standClear(places, cx, cz, solid);
  return places;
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

/** The New Year season puts up only the first of the trees, so those between the square and the sign come last. */
export function signViewLast<T extends readonly number[]>(trees: readonly T[], square: Pt, sign: Pt): T[] {
  const dx = sign[0] - square[0],
    dz = sign[1] - square[1];
  const d = Math.hypot(dx, dz) || 1;
  const hides = ([x, z]: T) => {
    const ahead = ((x - square[0]) * dx + (z - square[1]) * dz) / d;
    const aside = ((x - square[0]) * dz - (z - square[1]) * dx) / d;
    return ahead > 0 && ahead < d && Math.abs(aside) < SIGN_VIEW_HALF_M;
  };
  return [...trees.filter((t) => !hides(t)), ...trees.filter(hides)];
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
