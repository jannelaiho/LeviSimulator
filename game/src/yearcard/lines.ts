import { FIRST_YEAR, type Year } from "./book";

export const BOXES = 100;
const STEPS = [1, 2, 5];
const KM = 1000;
const WORTH_SHOWING_KM = 3;

/** As printed on the card, so that the two distances add up to the total. */
const tenths = (m: number): number => Math.floor(m / 100 + 1e-6) / 10;
export const totalKm = (y: Year): number => Math.round((tenths(y.down) + tenths(y.xc)) * 10) / 10;

export interface Boxes {
  /** kilometres in one box */
  step: number;
  crossed: number;
}

export function boxesOf(km: number): Boxes {
  let step = 1;
  for (let i = 0; km > step * BOXES; i++) step = STEPS[(i + 1) % STEPS.length] * 10 ** Math.floor((i + 1) / STEPS.length);
  return { step, crossed: Math.floor(km / step) };
}

export interface Line {
  label: string;
  value: string;
  unit: string;
}

const NOTHING = "–";
const count = (n: number): string => (n > 0 ? String(Math.floor(n)) : NOTHING);
export const kmText = (km: number): string => (km <= 0 ? NOTHING : km < 100 ? km.toFixed(1) : String(Math.floor(km)));

function best(y: Year, v: number | null, unit: string): Pick<Line, "value" | "unit"> {
  // after the first year an unbeaten best is not known to be nothing, so its line stays empty
  if (v === null) return { value: y.y === FIRST_YEAR ? NOTHING : "", unit };
  return { value: String(Math.floor(v)), unit };
}

export const linesOf = (y: Year): Line[] => [
  { label: "On downhill skis", value: kmText(tenths(y.down)), unit: "km" },
  { label: "On cross-country skis", value: kmText(tenths(y.xc)), unit: "km" },
  { label: "New lifts tried", value: count(y.lifts), unit: "" },
  { label: "Falls", value: count(y.falls), unit: "" },
  { label: "Top speed", ...best(y, y.speed, "km/h") },
  { label: "Longest jump", ...best(y, y.jump, "m") },
  { label: "Fish through the ice", value: count(y.fish), unit: "" },
  { label: "Drinks (not coffee)", value: count(y.drinks), unit: "" },
];

export function remarkOf(y: Year): string {
  const km = totalKm(y);
  if (km < 1) return "The skis look new.";
  if (y.falls > km) return "Falls more than once a km.";
  if (y.arrests >= 3) return "Thicker file at the poliisi.";
  if (y.drinks > km) return "More drinks than kilometres.";
  if (y.falls === 0 && km >= WORTH_SHOWING_KM) return "Not one fall. I asked twice.";
  if (y.xc > y.down) return "Knows where the tracks are.";
  if (y.xc === 0) return "Has not found my tracks yet.";
  return "In order. Same next year.";
}

export const hasAny = (y: Year): boolean => totalKm(y) > 0 || y.lifts > 0;
export const worthOpening = (y: Year): boolean => totalKm(y) >= WORTH_SHOWING_KM;

export function spoken(name: string, y: Year): string {
  const lines = linesOf(y).filter((l) => l.value && l.value !== NOTHING);
  return `${name}'s year in Levi, ${y.y}. ${totalKm(y)} km on skis. ${lines.map((l) => `${l.label}: ${l.value}${l.unit ? ` ${l.unit}` : ""}`).join(". ")}. Remarks: ${remarkOf(y)}`;
}

/** The New Year season lies on both sides of the turn: the card is for the year that is ending or has just ended. */
export const cardYear = (season: { id: string; month: number }, year: number): number | null =>
  season.id !== "nye" ? null : season.month === 1 ? year - 1 : year;
