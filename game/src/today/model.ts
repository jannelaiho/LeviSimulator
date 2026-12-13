/**
 * The Today card's content: what is on today, worked out from plain inputs so it can be tested without a browser.
 * today.feature.ts gathers the inputs from the daily book, the event schedule and the quest givers.
 */
import type { Happening } from "../events/schedule";

export interface GoalIn {
  name: string;
  desc: string;
  n: number;
  v: number;
  done: boolean;
}

export interface Spot {
  x: number;
  z: number;
}

export interface TodayHappening extends Spot {
  id: string;
  title: string;
  place: string;
  icon: string;
  /** "on now until 21:30", "in 25 min" or "at 22:00" */
  when: string;
  live: boolean;
}

export interface TodayQuest extends Spot {
  id: string;
  name: string;
  ready: boolean;
}

export interface TodayModel {
  goals: GoalIn[];
  /** false when the daily book has nothing yet (before the player is out on the fell) */
  haveGoals: boolean;
  left: string;
  streak: number;
  happening: TodayHappening | null;
  quest: TodayQuest | null;
}

const clock = (m: number): string => {
  const t = ((Math.floor(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/** The happening to point at: the one on now, otherwise the soonest to start. Weather (a storm, the aurora) is no place to go, and a surprise stays secret until it runs. A lost wallet and an injured skier are left off: it would still point at the spot after it is taken. */
export function nextHappening(plan: readonly Happening[], now: number): TodayHappening | null {
  let best: Happening | null = null;
  for (const h of plan) {
    if (
      h.end <= now ||
      h.kind === "storm" ||
      h.kind === "aurora" ||
      h.kind === "wallet" ||
      h.kind === "injured" ||
      h.kind === "moose" ||
      h.kind === "tree" ||
      h.kind === "impostor" ||
      h.kind === "luggage" ||
      h.kind === "flight"
    )
      continue;
    const live = h.start <= now;
    if (!live && (h.surprise || h.announce < 0 || h.announce > now)) continue;
    if (!best || h.start < best.start) best = h;
  }
  if (!best) return null;
  const live = best.start <= now;
  const mins = Math.ceil(best.start - now);
  return {
    id: best.id,
    title: best.title,
    place: best.place,
    icon: best.icon,
    x: best.x,
    z: best.z,
    live,
    when: live ? `on now until ${clock(best.end)}` : mins < 90 ? `in ${mins} min` : `at ${clock(best.start)}`,
  };
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export interface Acts {
  /** the game's taxi fare to a spot, or null when a taxi cannot be called right now */
  fare: (p: Spot) => number | null;
  /** how far away a spot is, as the player reads it */
  dist: (p: Spot) => string;
  marked: (id: string) => boolean;
}

function acts(id: string, p: Spot, a: Acts): string {
  const fare = a.fare(p);
  const far = fare !== null;
  return (
    `<span class="td-acts"><button type="button" data-a="map" data-id="${esc(id)}">${a.marked(id) ? "Clear marker" : "Show on map"}</button>` +
    (far ? `<button type="button" data-a="taxi" data-id="${esc(id)}">Taxi there · €${fare}</button>` : "") +
    `</span><small>${esc(a.dist(p))}</small>`
  );
}

/** Markup for the card body. Buttons carry data-a and data-id; the feature wires them. */
export function renderToday(m: TodayModel, a: Acts): string {
  const goals = m.haveGoals
    ? m.goals
        .map((g) => {
          const prog = g.n > 1 && !g.done ? ` <small>${Math.min(g.v, g.n)} / ${g.n}</small>` : "";
          return `<li class="${g.done ? "done" : ""}"><b>${esc(g.name)}</b>${prog}<span>${esc(g.desc)}</span></li>`;
        })
        .join("")
    : `<li class="none"><span>Today's three appear once you are out on the fell.</span></li>`;
  const hap = m.happening
    ? `<section><h3>Next happening</h3><p><b>${esc(m.happening.title)}</b> <span>${esc(m.happening.when)}</span></p><p class="at">${esc(m.happening.place)}</p>${acts(m.happening.id, m.happening, a)}</section>`
    : "";
  const q = m.quest
    ? `<section><h3>Nearest quest</h3><p><b>${esc(m.quest.name)}</b> <span>${m.quest.ready ? "is waiting for your report" : "has a job for you"}</span></p>${acts(m.quest.id, m.quest, a)}</section>`
    : "";
  return (
    `<header><h2>Today</h2><span>${m.haveGoals ? `new three in ${esc(m.left)}${m.streak ? ` · streak ${m.streak}` : ""}` : ""}</span></header>` +
    `<ul class="td-goals">${goals}</ul>${hap}${q}<footer><button type="button" data-a="close">Close</button></footer>`
  );
}
