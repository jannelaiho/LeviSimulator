import { raceRow, type RaceResult } from "../race/results";
import { closeButton } from "../ui/closeButton";

export interface DayMark {
  day: number;
  money: number;
  skied: number;
  drinks: number;
  crashes: number;
  /** the card of a day that has ended and that the player has not seen yet */
  due?: Recap;
}

export interface Recap {
  day: number;
  skiedM: number;
  drinks: number;
  crashes: number;
  money: number;
  home?: string;
  races?: RaceResult[];
}

const MIN_SKIED_M = 200;
const MIN_MONEY = 5;

const n = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

const cleanDue = (v: unknown): Recap | null => {
  const o = v as Partial<Record<keyof Recap, unknown>> | null;
  if (!o || typeof o !== "object") return null;
  if (!n(o.day) || !n(o.skiedM) || !n(o.drinks) || !n(o.crashes) || !n(o.money)) return null;
  const due: Recap = { day: o.day, skiedM: o.skiedM, drinks: o.drinks, crashes: o.crashes, money: o.money };
  if (typeof o.home === "string") due.home = o.home;
  return due;
};

export const cleanMark = (v: unknown): DayMark | null => {
  const o = v as Partial<Record<keyof DayMark, unknown>> | null;
  if (!o || typeof o !== "object") return null;
  if (!n(o.day) || !n(o.money) || !n(o.skied) || !n(o.drinks) || !n(o.crashes) || o.day < 1) return null;
  const mark: DayMark = { day: o.day, money: o.money, skied: o.skied, drinks: o.drinks, crashes: o.crashes };
  const due = cleanDue(o.due);
  if (due) mark.due = due;
  return mark;
};

export function recapOf(from: DayMark, to: DayMark): Recap | null {
  const skiedM = to.skied - from.skied;
  const drinks = to.drinks - from.drinks;
  const crashes = to.crashes - from.crashes;
  if (skiedM < 0 || drinks < 0 || crashes < 0) return null;
  return { day: from.day, skiedM, drinks, crashes, money: Math.round(to.money - from.money) };
}

export const worthShowing = (r: Recap): boolean =>
  r.skiedM >= MIN_SKIED_M || r.drinks > 0 || r.crashes > 0 || Math.abs(r.money) >= MIN_MONEY || !!r.home || !!r.races?.length;

const dist = (m: number): string => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const eur = (n: number): string => `${n < 0 ? "−" : "+"}€${Math.abs(n)}`;

export function closer(r: Recap): string {
  if (r.drinks >= 4) return "Tomorrow will have opinions.";
  if (r.crashes >= 3) return "The fell won this one.";
  if (r.crashes === 0 && r.skiedM >= 3000) return "Not a scratch.";
  if (r.money <= -50) return "The wallet had a hard day.";
  if (r.money >= 50) return "A good day for the wallet.";
  if (r.home) return "The sauna was warm.";
  return "";
}

export interface Row {
  value: string;
  label: string;
}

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

export function renderRecap(r: Recap, title: string, year = false): string {
  const list = rows(r);
  const body = list.length
    ? `<dl>${list.map((x) => `<div><dt>${x.label}</dt><dd>${x.value}</dd></div>`).join("")}</dl>`
    : `<p class="rc-none">Nothing to report yet.</p>`;
  const line = list.length ? closer(r) : "";
  return `<header><h2>${title}</h2></header>${body}${line ? `<p class="rc-line">${line}</p>` : ""}<footer>${year ? `<button type="button" data-a="year">Your year</button>` : ""}${closeButton()}</footer>`;
}
