/**
 * The end-of-day recap's content, worked out from plain inputs so it can be tested without a browser.
 * recap.feature.ts takes a mark when each in-game day starts and compares it with the counters when the day ends.
 */
import { raceRow, type RaceResult } from "../race/results";

/** The counters read at one moment: the start of an in-game day, or now. */
export interface DayMark {
  day: number;
  money: number;
  /** metres skied, from the save's lifetime record */
  skied: number;
  drinks: number;
  crashes: number;
}

export interface Recap {
  day: number;
  skiedM: number;
  drinks: number;
  crashes: number;
  /** money made (positive) or spent (negative) over the day */
  money: number;
  /** where the night that ended the day was slept, when it was somewhere of the player's own */
  home?: string;
  /** live races the player finished that day */
  races?: RaceResult[];
}

/** Below these a day has nothing worth a card. */
const MIN_SKIED_M = 200;
const MIN_MONEY = 5;

export const cleanMark = (v: unknown): DayMark | null => {
  const o = v as Partial<Record<keyof DayMark, unknown>> | null;
  if (!o || typeof o !== "object") return null;
  const n = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
  if (!n(o.day) || !n(o.money) || !n(o.skied) || !n(o.drinks) || !n(o.crashes) || o.day < 1) return null;
  return { day: o.day, money: o.money, skied: o.skied, drinks: o.drinks, crashes: o.crashes };
};

/**
 * What happened between two marks. Null when the counters went backwards (another save was loaded), so the card
 * never reports a day that is not this player's.
 */
export function recapOf(from: DayMark, to: DayMark): Recap | null {
  const skiedM = to.skied - from.skied;
  const drinks = to.drinks - from.drinks;
  const crashes = to.crashes - from.crashes;
  if (skiedM < 0 || drinks < 0 || crashes < 0) return null;
  return { day: from.day, skiedM, drinks, crashes, money: Math.round(to.money - from.money) };
}

/** Whether a finished day is worth showing: a quiet day (a morning in bed) gets no card. */
export const worthShowing = (r: Recap): boolean =>
  r.skiedM >= MIN_SKIED_M || r.drinks > 0 || r.crashes > 0 || Math.abs(r.money) >= MIN_MONEY || !!r.home || !!r.races?.length;

const dist = (m: number): string => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const eur = (n: number): string => `${n < 0 ? "−" : "+"}€${Math.abs(n)}`;

/** A dry closing line; the humour is in what happened, so it only reads the numbers. */
export function closer(r: Recap): string {
  if (r.drinks >= 4) return "Tomorrow will have opinions.";
  if (r.crashes >= 3) return "The fell won this one.";
  if (r.crashes === 0 && r.skiedM >= 3000) return "Not a scratch.";
  if (r.money <= -50) return "Lapland is not cheap.";
  if (r.money >= 50) return "A good day for the wallet.";
  if (r.home) return "The sauna was warm.";
  return "";
}

export interface Row {
  value: string;
  label: string;
}

/** The rows to print, skipping the ones that are zero. */
export function rows(r: Recap): Row[] {
  const out: Row[] = [];
  if (r.skiedM >= MIN_SKIED_M) out.push({ value: dist(r.skiedM), label: "skied" });
  if (r.drinks > 0) out.push({ value: String(r.drinks), label: r.drinks === 1 ? "drink" : "drinks" });
  if (r.crashes > 0) out.push({ value: String(r.crashes), label: r.crashes === 1 ? "crash" : "crashes" });
  if (Math.abs(r.money) >= MIN_MONEY) out.push({ value: eur(r.money), label: r.money < 0 ? "spent" : "earned" });
  const race = raceRow(r.races ?? []);
  if (race) out.push(race);
  if (r.home) out.push({ value: r.home, label: "slept at" });
  return out;
}

/** Markup for the card body; one close button carries data-a. */
export function renderRecap(r: Recap, title: string): string {
  const list = rows(r);
  const body = list.length
    ? `<dl>${list.map((x) => `<div><dt>${x.label}</dt><dd>${x.value}</dd></div>`).join("")}</dl>`
    : `<p class="rc-none">Nothing to report yet.</p>`;
  const line = list.length ? closer(r) : "";
  return `<header><h2>${title}</h2></header>${body}${line ? `<p class="rc-line">${line}</p>` : ""}<footer><button type="button" data-a="close">Close</button></footer>`;
}
