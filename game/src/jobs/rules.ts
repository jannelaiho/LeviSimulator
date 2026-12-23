import type { Load } from "../npc/loads";
import { taggedVenueId } from "../place/venues";

export interface JobBoard {
  venue: string;
  what: string;
  icon: string;
  sign: string;
  pickup: string;
  load: Load;
}

export const JOB_BOARDS: readonly JobBoard[] = [
  {
    venue: taggedVenueId("job:pizzas"),
    what: "pizzas",
    icon: "🍕",
    sign: "PIZZA DRIVERS WANTED",
    pickup: "Three boxes, still steaming. The cook taps the clock on the wall.",
    load: "pizzas",
  },
  {
    venue: taggedVenueId("job:groceries"),
    what: "groceries",
    icon: "🛒",
    sign: "DELIVERY HELP WANTED",
    pickup: "Two bags: salmiakki, rye bread, eleven bottles of lonkero.",
    load: "groceries",
  },
  {
    venue: taggedVenueId("job:skiBag"),
    what: "ski bag",
    icon: "🎿",
    sign: "SKI BAG COURIER",
    pickup: "A guest left their skis behind. The bag weighs more than you.",
    load: "skiBag",
  },
];

const TO_KINDS: ReadonlySet<string> = new Set(["hotel", "restaurant", "cafe", "bar", "club", "sauna"]);

export const MIN_RUN_M = 200;
export const MAX_RUN_M = 2200;
export const BASE_PAY = 15;
export const PAY_PER_KM = 50;
export const MAX_TIP = 0.5;
export const LATE_PAY = 0.5;
export const LIMIT_BASE_S = 60;
export const LIMIT_SPEED = 4.2;

export interface Venue {
  id: string;
  name: string;
  kind: string;
  door: readonly [number, number];
}

export interface Run {
  board: string;
  to: string;
  toName: string;
  x: number;
  z: number;
  dist: number;
  pay: number;
  limit: number;
  t: number;
}

export function boardOf(venue: string): JobBoard | undefined {
  return JOB_BOARDS.find((b) => b.venue === venue);
}

export const runPay = (dist: number): number => Math.round(BASE_PAY + (PAY_PER_KM * dist) / 1000);
export const runLimit = (dist: number): number => Math.round(LIMIT_BASE_S + dist / LIMIT_SPEED);

export function pickRun(from: Venue, venues: readonly Venue[], rand: number, last = ""): Run | null {
  const fits: { v: Venue; d: number }[] = [];
  for (const v of venues) {
    if (v.id === from.id || v.id === last || !TO_KINDS.has(v.kind)) continue;
    const d = Math.hypot(v.door[0] - from.door[0], v.door[1] - from.door[1]);
    if (d >= MIN_RUN_M && d <= MAX_RUN_M) fits.push({ v, d });
  }
  if (!fits.length) return null;
  const { v, d } = fits[Math.min(fits.length - 1, Math.floor(rand * fits.length))];
  return { board: from.id, to: v.id, toName: v.name, x: v.door[0], z: v.door[1], dist: Math.round(d), pay: runPay(d), limit: runLimit(d), t: 0 };
}

export interface Settled {
  paid: number;
  tip: number;
  late: boolean;
}

export function settle(r: Run): Settled {
  if (r.t > r.limit) return { paid: Math.round(r.pay * LATE_PAY), tip: 0, late: true };
  const left = 1 - r.t / r.limit;
  return { paid: r.pay, tip: Math.round(r.pay * MAX_TIP * left), late: false };
}

export function timeLeft(r: Run): string {
  const s = Math.ceil(r.limit - r.t);
  if (s < 0) return "late";
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
