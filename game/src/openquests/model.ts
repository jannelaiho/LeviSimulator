/**
 * What the map's Open quests tab lists, as plain data: the player's open quests sorted into Main (Local Legend arcs,
 * Arrival day), Side and errands (everything else they have taken on) and Happening now (live encounters). The feature
 * (openQuests.feature.ts) gathers the inputs from the quest log, the legend, arrival, hotel stay and the events system;
 * nothing here touches the game, so it is unit tested alone.
 */

export interface Place {
  x: number;
  z: number;
  name: string;
  icon: string;
}

export interface QuestIn {
  id: string;
  title: string;
  /** what to do now, already worded for the player */
  text: string;
  prog: string;
  step: number;
  steps: number;
  place: Place | null;
  /** the legend arc this quest would advance, as the giver's name */
  arc: string | null;
}

export interface Input {
  quests: QuestIn[];
  coop: { title: string; step: string; prog: string; who: string } | null;
  /** arcs the player has started and not finished, whether or not one of their quests is on now */
  arcs: { giver: string; name: string; problem: string; n: number }[];
  arrival: { done: number; total: number; name: string; text: string; place: Place | null } | null;
  stay: { text: string; place: Place | null } | null;
  /** jobs on offer now, nearest giver first (the quest system has already left out locked and hidden ones) */
  offers: { id: string; title: string; pitch: string; money: number; giver: string; name: string; role: string; place: Place; begins: string | null }[];
  /** giver ids the player has talked to or finished a job for */
  met: string[];
  live: { key: string; title: string; icon: string; left: number; place: Place | null }[];
}

export interface Row {
  /** also the waypoint id, so the marker toggles on the same row */
  id: string;
  title: string;
  sub: string;
  /** a second, fainter line: the quest's own progress such as "2 of 5 drinks" */
  detail: string;
  prog: string;
  place: Place | null;
}

export interface Job {
  id: string;
  title: string;
  hook: string;
  money: number;
  /** whose Local Legend story this job moves forward, when it does */
  begins: string | null;
}

export interface Giver {
  /** also the waypoint id, so the marker toggles on the same row */
  id: string;
  name: string;
  role: string;
  fresh: boolean;
  place: Place;
  jobs: Job[];
}

export interface Sections {
  main: Row[];
  side: Row[];
  live: Row[];
}

/** minutes left in an encounter's window, as "12 min left"; NaN has no known end */
export const leftText = (m: number): string => (Number.isFinite(m) && m > 0 ? `${Math.ceil(m)} min left` : "");

export function group(i: Input): Sections {
  const main: Row[] = [];
  const side: Row[] = [];
  if (i.arrival)
    main.push({
      id: "arrival",
      title: "Arrival day",
      detail: "",
      sub: `${i.arrival.name}: ${i.arrival.text}`,
      prog: `${i.arrival.done}/${i.arrival.total}`,
      place: i.arrival.place,
    });
  const withQuest = new Set<string>();
  for (const q of i.quests) {
    const row: Row = { id: `q:${q.id}`, title: q.title, sub: q.text, detail: q.prog, prog: `${q.step}/${q.steps}`, place: q.place };
    if (q.arc) {
      withQuest.add(q.arc);
      row.sub = `${q.text} · ${q.arc}'s story`;
      main.push(row);
    } else side.push(row);
  }
  for (const a of i.arcs)
    if (!withQuest.has(a.name)) main.push({ id: `arc:${a.giver}`, title: `${a.name}'s story`, sub: a.problem, detail: "", prog: `${a.n}/3`, place: null });
  if (i.stay) side.push({ id: "stay", title: "Check in at your hotel", sub: i.stay.text, detail: "", prog: "", place: i.stay.place });
  if (i.coop) side.push({ id: "coop", title: i.coop.title, sub: `${i.coop.step} · with ${i.coop.who}`, detail: "", prog: i.coop.prog, place: null });
  const live = i.live.map((e) => ({ id: `enc:${e.key}`, title: e.title, sub: leftText(e.left), detail: "", prog: "", place: e.place }));
  return { main, side, live };
}

/** A giver's pitch is a quoted speech; the panel shows its first sentence, without the quotes, cut at a word. */
export function hook(pitch: string, max = 72): string {
  const t = pitch.replace(/^["\s]+|["\s]+$/g, "").replace(/\s+\([^)]*\)\s*$/, "");
  const first = /^.+?[.!?](?=\s|$)/.exec(t)?.[0] ?? t;
  if (first.length <= max) return first;
  const cut = first.slice(0, max).replace(/\s+\S*$/, "");
  return `${cut}…`;
}

/** The Available tab: the jobs nobody has taken yet, grouped under the giver who offers them, in the order offered. */
export function givers(i: Input): Giver[] {
  const out = new Map<string, Giver>();
  for (const o of i.offers) {
    let g = out.get(o.giver);
    if (!g) out.set(o.giver, (g = { id: `giver:${o.giver}`, name: o.name, role: o.role, fresh: !i.met.includes(o.giver), place: o.place, jobs: [] }));
    g.jobs.push({ id: o.id, title: o.title, hook: hook(o.pitch), money: o.money, begins: o.begins });
  }
  // a story job first, so what starts a Local Legend arc is the first thing under its giver
  for (const g of out.values()) g.jobs.sort((a, b) => Number(!!b.begins) - Number(!!a.begins));
  return [...out.values()];
}

export const isEmpty = (s: Sections): boolean => !s.main.length && !s.side.length && !s.live.length;
