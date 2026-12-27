import { season } from "../season";
import type { SimState } from "../sim/types";
import type { PressState, Shot } from "./types";

export interface Subject {
  name: string;
  pay: number;
  headline: string;
}

const SUBJECTS = {
  reindeer: { name: "a reindeer", pay: 30, headline: "Reindeer in road, road closed" },
  skier: { name: "a skier at speed", pay: 25, headline: "Skier reaches bottom" },
  crash: { name: "a skier in the snow", pay: 60, headline: "Snow found to be hard" },
  fight: { name: "a fight", pay: 45, headline: "Two opinions, one queue" },
  friend: { name: "a tourist", pay: 20, headline: "Tourist found in Sirkka" },
  hare: { name: "a hare", pay: 35, headline: "Hare seen, has left" },
  fox: { name: "a fox", pay: 45, headline: "Fox denies everything" },
  squirrel: { name: "a squirrel", pay: 30, headline: "Squirrel forgets where" },
  ptarmigan: { name: "a ptarmigan", pay: 45, headline: "White bird, white snow" },
  capercaillie: { name: "a capercaillie", pay: 55, headline: "Capercaillie wins argument" },
  jay: { name: "a Siberian jay", pay: 30, headline: "Jay takes sausage" },
  raven: { name: "a raven", pay: 30, headline: "Raven looked at editor" },
  owl: { name: "an owl", pay: 55, headline: "Owl awake at night" },
  dog: { name: "a dog", pay: 20, headline: "Good dog, says owner" },
  wolverine: { name: "a wolverine", pay: 130, headline: "Wolverine in good mood" },
  moose: { name: "a moose", pay: 90, headline: "Moose declines interview" },
  bear: { name: "a bear", pay: 140, headline: "Bear up early" },
  yeti: { name: "something hairy", pay: 150, headline: "Hairy tourist, no booking" },
  fireworks: { name: "the midnight fireworks", pay: 50, headline: "New year, same village" },
  aurora: { name: "the northern lights", pay: 80, headline: "Lights left on all night" },
} as const satisfies Record<string, Subject>;

export type SubjectKey = keyof typeof SUBJECTS;
const EVENT = "event:";
const EVENT_PAY = 60;

export const isSubject = (key: string): key is SubjectKey => Object.hasOwn(SUBJECTS, key);
export const eventKey = (kind: string): string => EVENT + kind;

/** `title` names a happening; the other subjects have names of their own. */
export function subjectOf(key: string, title: string): Subject {
  return isSubject(key) ? SUBJECTS[key] : { name: title, pay: EVENT_PAY, headline: title };
}

/** What can be found on any day, by somebody without a car. */
export const WANTED: readonly SubjectKey[] = ["hare", "crash", "reindeer", "fight", "skier"];
export const WANTED_TIMES = 3;
/** In the New Year season every game midnight has a show, and the paper wants nothing else. */
export const wantedOn = (day: number): SubjectKey =>
  season().id === "nye" ? "fireworks" : WANTED[(((day * 2) % WANTED.length) + WANTED.length) % WANTED.length];

const FULL_SIZE = 0.3;
const LEAST_SIZE = 0.025;
const LEAST_SHARE = 0.35;
const EDGE = 0.92;

/**
 * How good a picture of something is, 0 to 1, or 0 when it is too small or cut off: `size` is its half height against half the
 * picture's height, `x` and `y` its place in the picture, 0 in the middle and 1 at the edge.
 */
export function quality(size: number, x: number, y: number): number {
  const off = Math.max(0, Math.max(Math.abs(x), Math.abs(y)) - size / 2);
  if (size < LEAST_SIZE || off > EDGE) return 0;
  const close = Math.min(1, size / FULL_SIZE);
  const middle = off < 0.5 ? 1 : 1 - (off - 0.5) / (EDGE - 0.5) / 2;
  return close * middle;
}

export function priceOf(key: string, title: string, good: number, day: number): number {
  const times = key === wantedOn(day) ? WANTED_TIMES : 1;
  return Math.round(subjectOf(key, title).pay * (LEAST_SHARE + (1 - LEAST_SHARE) * Math.min(1, good))) * times;
}

const DAY_MIN = 1440;
export const pressOf = (s: SimState): PressState => (s.press ??= { roll: [], sold: {}, sales: 0 });

const dayOf = (time: number): number => Math.floor(time / DAY_MIN) + 1;

/** Whether the paper has enough of a subject: for a whole day after a sale, but the picture a day wants is bought once that day. */
export function soldToday(s: SimState, key: string): boolean {
  const today = dayOf(s.time);
  if (key === wantedOn(today)) return (s.press?.wishDay ?? 0) >= today;
  const t = s.press?.sold[key];
  return t !== undefined && s.time - t < DAY_MIN;
}

/** What a kept picture pays now: one taken before its day came pays the triple price on that day. */
export const payNow = (s: SimState, r: Shot): number => (!r.wished && r.key === wantedOn(dayOf(s.time)) ? r.pay * WANTED_TIMES : r.pay);

export interface Found {
  key: string;
  title: string;
  good: number;
}

/** What in the picture brings the player most: what the paper lacks and the unsold pictures do not show as well comes first. */
export function bestShot(s: SimState, found: readonly Found[]): (Found & Shot) | null {
  let top: (Found & Shot) | null = null;
  let most = -1;
  for (const f of found) {
    const today = dayOf(s.time);
    const pay = priceOf(f.key, f.title, f.good, today);
    const waiting = s.press?.roll.find((r) => r.key === f.key);
    const have = waiting ? payNow(s, waiting) : 0;
    const gain = soldToday(s, f.key) ? 0 : Math.max(0, pay - have);
    if (gain > most) (most = gain), (top = { ...f, pay, wished: f.key === wantedOn(today) ? today : undefined });
  }
  return top;
}

export type Kept = "new" | "better" | "worse" | "sold";

/** Keeps the picture unless the paper has the subject already today or a better one is waiting to be sold. */
export function keepShot(s: SimState, shot: Shot): Kept {
  if (soldToday(s, shot.key)) return "sold";
  const { roll } = pressOf(s);
  const i = roll.findIndex((r) => r.key === shot.key);
  if (i < 0) return (roll.push(shot), "new");
  const pay = payNow(s, roll[i]);
  if (pay >= shot.pay) {
    if (shot.wished) roll[i] = { ...roll[i], pay, wished: shot.wished };
    return "worse";
  }
  roll[i] = shot;
  return "better";
}

export const rollPay = (s: SimState): number => (s.press?.roll ?? []).reduce((sum, r) => sum + payNow(s, r), 0);

/** Sells every picture and gives them back, the dearest first. */
export function sellRoll(s: SimState): Shot[] {
  const press = pressOf(s);
  const out = press.roll.map((r) => ({ ...r, pay: payNow(s, r) })).sort((a, b) => b.pay - a.pay);
  const today = dayOf(s.time);
  press.roll = [];
  for (const key in press.sold) if (s.time - press.sold[key] >= DAY_MIN) delete press.sold[key];
  for (const r of out) {
    s.stats.money += r.pay;
    press.sold[r.key] = s.time;
    press.wishDay = Math.max(press.wishDay ?? 0, r.key === wantedOn(today) ? today : (r.wished ?? 0));
  }
  if (out.length) press.sales++;
  return out;
}

const DEAREST = SUBJECTS.yeti.pay * WANTED_TIMES;
const ROLL_MOST = 60;

export function cleanPress(s: SimState): void {
  if (s.press === undefined) return;
  const raw: Partial<Record<keyof PressState, unknown>> = s.press && typeof s.press === "object" ? s.press : {};
  const sold: Record<string, number> = {};
  if (raw.sold && typeof raw.sold === "object")
    for (const [key, t] of Object.entries(raw.sold)) if (typeof t === "number" && Number.isFinite(t)) sold[key] = Math.min(t, s.time);
  const seen = new Set<string>();
  const roll = (Array.isArray(raw.roll) ? raw.roll : []).filter((r: Partial<Shot> | null): r is Shot => {
    const good =
      !!r && typeof r.key === "string" && typeof r.title === "string" && typeof r.pay === "number" && r.pay > 0 && r.pay <= DEAREST && !seen.has(r.key);
    if (good) seen.add(r.key!);
    return good && (isSubject(r.key!) || r.key!.startsWith(EVENT));
  });
  s.press = { roll: roll.slice(0, ROLL_MOST), sold, sales: typeof raw.sales === "number" && raw.sales > 0 ? raw.sales : 0 };
  if (typeof raw.wishDay === "number") s.press.wishDay = raw.wishDay;
}
