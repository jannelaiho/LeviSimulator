/**
 * Delivery runs, the rules: which venue a run goes to, what it pays and how long it may take. Plain data and pure
 * functions so the unit test can check the pay without a browser; jobs.feature.ts is the glue.
 *
 * Pay is tuned so steady deliveries earn roughly €1000 an hour on foot and more with a car or a snowmobile: a cabin
 * (€3000) is a long evening of work, not a week. Every other income in the game is one-off or capped per day.
 */

export interface JobBoard {
  /** venue id the board stands beside (stable ids in features.json) */
  venue: string;
  /** what is carried, for the prompt and toasts */
  what: string;
  icon: string;
  /** shown on the sign */
  sign: string;
  /** a line for the toast when a run is taken */
  pickup: string;
}

export const JOB_BOARDS: readonly JobBoard[] = [
  { venue: "v17", what: "pizzas", icon: "🍕", sign: "PIZZA DRIVERS WANTED", pickup: "Three boxes, still steaming. The cook taps the clock on the wall." },
  { venue: "v39", what: "groceries", icon: "🛒", sign: "DELIVERY HELP WANTED", pickup: "Two bags: salmiakki, rye bread, eleven bottles of lonkero." },
  { venue: "v43", what: "a ski bag", icon: "🎿", sign: "SKI BAG COURIER", pickup: "A guest left their skis behind. The bag weighs more than you." },
];

/** venue kinds a run can go to: places with a front desk or a counter to hand things over at */
const TO_KINDS: ReadonlySet<string> = new Set(["hotel", "restaurant", "cafe", "bar", "club", "sauna"]);

export const MIN_RUN_M = 200;
export const MAX_RUN_M = 2200;
/** a run's straight-line pay: a flat call-out plus a rate per kilometre */
export const BASE_PAY = 15;
export const PAY_PER_KM = 50;
/** fraction of the pay added as a tip when delivered with all the time left, falling to nothing at the limit */
export const MAX_TIP = 0.5;
/** fraction of the pay a late run still earns */
export const LATE_PAY = 0.5;
/** seconds allowed: a minute to get going, then a jog of this many metres a second */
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
  /** seconds since the run was taken */
  t: number;
}

export function boardOf(venue: string): JobBoard | undefined {
  return JOB_BOARDS.find((b) => b.venue === venue);
}

export const runPay = (dist: number): number => Math.round(BASE_PAY + (PAY_PER_KM * dist) / 1000);
export const runLimit = (dist: number): number => Math.round(LIMIT_BASE_S + dist / LIMIT_SPEED);

/**
 * A run from the board's venue to another venue between MIN_RUN_M and MAX_RUN_M away, chosen by rand (0..1), and
 * not the last destination. Null when no venue fits.
 */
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

/** What a run pays when handed over now: the pay and a speed tip on time, part of the pay when late. */
export function settle(r: Run): Settled {
  if (r.t > r.limit) return { paid: Math.round(r.pay * LATE_PAY), tip: 0, late: true };
  const left = 1 - r.t / r.limit;
  return { paid: r.pay, tip: Math.round(r.pay * MAX_TIP * left), late: false };
}

/** "1:05" for the seconds left, "late" past the limit */
export function timeLeft(r: Run): string {
  const s = Math.ceil(r.limit - r.t);
  if (s < 0) return "late";
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
