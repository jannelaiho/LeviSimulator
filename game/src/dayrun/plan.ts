import pack from "../../../places/levi/dayrun.json" with { type: "json" };

export type Rule = "time" | "falls" | "glide" | "air";

export interface DayCourse {
  id: string;
  title: string;
  rule: Rule;
  m: number;
}

export interface DayPlan extends DayCourse {
  day: number;
  no: number;
}

export const FIRST_DAY = Date.UTC(2026, 11, 23) / 86_400_000;
export const COURSES = pack.courses as readonly DayCourse[];

export const FALL_S = 5;
export const BRAKE_S = 1;
export const AIR_S = 2;
export const AIR_MIN_S = 0.3;

export const RULE_TEXT: Record<Rule, string> = {
  time: "Fastest down wins.",
  falls: `Every fall costs ${FALL_S} seconds.`,
  glide: "Every second of braking costs another one.",
  air: `Every second in the air takes ${AIR_S} off your time.`,
};

export function planOf(day: number, courses: readonly DayCourse[] = COURSES): DayPlan | null {
  if (!courses.length) return null;
  const i = day - FIRST_DAY;
  const c = courses[((i % courses.length) + courses.length) % courses.length];
  return { ...c, day, no: Math.max(1, i + 1) };
}

export const isSled = (c: DayCourse): boolean => c.id.startsWith("ks:");

export interface Rider {
  mode: string;
  grounded: boolean;
  plough: boolean;
  airTime: number;
  speed: number;
}

export class Tally {
  falls = 0;
  braked = 0;
  air = 0;
  private crashes = 0;

  reset(crashes: number): void {
    this.falls = this.braked = this.air = 0;
    this.crashes = crashes;
  }

  step(dt: number, crashes: number, p: Rider, skidding: boolean): void {
    if (crashes > this.crashes) this.falls += crashes - this.crashes;
    this.crashes = crashes;
    if (p.mode !== "ski") return;
    // airTime keeps its last value after a fall, so it says "in the air" only while the skis are off the snow
    if (!p.grounded) this.air += p.airTime > AIR_MIN_S ? dt : 0;
    else if (p.speed > 1 && (p.plough || skidding)) this.braked += dt;
  }

  delta(rule: Rule): number {
    if (rule === "falls") return this.falls * FALL_S;
    if (rule === "glide") return this.braked * BRAKE_S;
    if (rule === "air") return this.air ? -this.air * AIR_S : 0;
    return 0;
  }

  note(rule: Rule): string {
    const d = this.delta(rule);
    if (rule === "falls") return this.falls ? `${this.falls} ${this.falls === 1 ? "fall" : "falls"}, +${d} s` : "no falls";
    if (rule === "glide") return this.braked >= 0.05 ? `braked ${this.braked.toFixed(1)} s` : "no braking";
    if (rule === "air") return `${this.air.toFixed(1)} s in the air`;
    return "";
  }
}

export const MIN_SHARE = 0.5;
export const MAX_ADD_S = 900;

export const scoreOf = (time: number, delta: number): number => Math.round(Math.min(time + MAX_ADD_S, Math.max(time * MIN_SHARE, time + delta)) * 100) / 100;

export const plausibleScore = (rule: Rule, time: number, score: number): boolean =>
  Number.isFinite(score) && score >= (rule === "air" ? time * MIN_SHARE : time) - 0.02 && score <= time + MAX_ADD_S + 0.02;

const ordinal = (n: number): string => {
  const t = n % 100;
  return `${n}${t > 10 && t < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
};

export const CROWD = 10;

export function standing(place: number, n: number, when = "today"): string {
  if (!(place > 0) || n < 1) return "";
  if (n === 1) return `first one down ${when}`;
  if (place === 1) return `fastest of ${n} ${when}`;
  const better = Math.floor((100 * (n - place)) / (n - 1));
  return n >= CROWD && better > 0 ? `better than ${better} % ${when}` : `${ordinal(place)} of ${n} ${when}`;
}

export function nextLine(day: number, today: number): string {
  const next = planOf(Math.max(day + 1, today));
  return next ? `${next.day > today ? "Tomorrow" : "Today"}: ${next.title}${isSled(next) ? ", on a kick sled" : ""}.` : "";
}

export function shareText(p: DayPlan, score: string, note: string, place: string, url: string): string {
  return `Levi Simulator, Run of the day ${p.no}\n${p.title}: ${[score, note, place].filter(Boolean).join(" · ")}\n${url}`;
}
