import type { SimState } from "../sim/types";
import type { ColdCommand, ColdState } from "./simTypes";

export const BOARD = "town.cold";
export const STILL_ENOUGH = 0.45;
export const WARMEST_C = -10;
export const SETTLED_C = 0.12;
const SETTLE_S = 1.6;
const CARRIED_S = 14;
const FUN_LEAST = 5;
const FUN_PER_C = 0.8;
const DAY_STILL = 0.3;

const smooth = (x: number): number => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};

const nightShare = (hour: number): number => (hour >= 12 ? smooth((hour - 16) / 2) : 1 - smooth((hour - 8) / 2));

/** How far the cold has settled: 1 on a still, clear night, 0 in cloud or wind. */
export function stillness(cloud: number, windMs: number, hour: number, daylight: number): number {
  const night = nightShare(hour);
  const share = night + (1 - night) * DAY_STILL * (1 - Math.min(1, daylight));
  return (1 - smooth((cloud - 0.2) / 0.55)) * (1 - smooth((windMs - 1.6) / 2.6)) * share;
}

/** Nights run from noon to noon of the world's clock. */
export const nightOf = (now: number): number => Math.floor((now + 720) / 1440);

export function follow(shown: number, real: number, dt: number, looking: boolean): number {
  return shown + (real - shown) * (1 - Math.exp(-dt / (looking ? SETTLE_S : CARRIED_S)));
}

export const tenth = (c: number): number => Math.round(c * 10) / 10;
export const degrees = (c: number): string => `${c < 0 ? "−" : ""}${Math.abs(tenth(c)).toFixed(1)} °C`;

export function comparedTo(last: number | null, c: number): string {
  if (last === null) return "";
  const d = tenth(tenth(c) - tenth(last));
  return d === 0 ? "the same as your last stop" : `${Math.abs(d).toFixed(1)} ${d < 0 ? "colder" : "milder"} than your last stop`;
}

const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

export function whereFrom(x: number, z: number, home: readonly [number, number]): string {
  const dx = x - home[0],
    dz = z - home[1];
  const m = Math.hypot(dx, dz);
  if (m < 100) return "on the village square";
  const side = WINDS[((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8];
  return `${m < 950 ? `${Math.round(m / 100) * 100} m` : `${(m / 1000).toFixed(1)} km`} ${side}`;
}

export function cleanCold(s: SimState): void {
  if (s.cold === undefined) return;
  const raw: Partial<Record<keyof ColdState, unknown>> = s.cold && typeof s.cold === "object" ? s.cold : {};
  s.cold = { v: 1, out: raw.out === true, night: typeof raw.night === "number" && Number.isInteger(raw.night) ? raw.night : null };
}

export function applyColdCommand(s: SimState, c: ColdCommand): void {
  s.cold ??= { v: 1, out: false, night: null };
  if (c.a === "take") s.cold.out = true;
  else if (c.a === "back") s.cold.out = false;
  else if (s.cold.out && s.cold.night !== c.night) {
    s.cold.out = false;
    s.cold.night = c.night;
    s.stats.fun += Math.round(FUN_LEAST + Math.max(0, WARMEST_C - c.tempC) * FUN_PER_C);
  }
}
