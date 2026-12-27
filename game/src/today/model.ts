import { type Happening, inTodayList } from "../events/schedule";
import { closeButton } from "../ui/closeButton";
import { escapeHtml as esc } from "../ui/escapeHtml";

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
  reach?: number;
}

export interface TodayHappening extends Spot {
  id: string;
  title: string;
  place: string;
  icon: string;
  when: string;
  live: boolean;
}

export interface TodayQuest extends Spot {
  id: string;
  name: string;
  ready: boolean;
}

export interface TodayRun extends Spot {
  id: string;
  title: string;
  course: string;
  rule: string;
  result: string;
}

export interface TodayEvening extends Spot {
  id: string;
  name: string;
  icon: string;
  title: string;
  line: string;
  v?: number;
  n?: number;
}

export interface TodayWork extends Spot {
  id: string;
  name: string;
  icon: string;
  title: string;
  line: string;
}

export interface TodayPassing extends Spot {
  id: string;
  name: string;
  icon: string;
  when: string;
  line: string;
}

export interface TodayBeaten {
  id: string;
  nick: string;
  title: string;
  value: string;
  mine: string;
  /** the top of the piste, where their ghost can be raced; a board has none */
  spot: Spot | null;
  how: string;
  more: number;
}

export interface TodayModel {
  goals: GoalIn[];
  haveGoals: boolean;
  left: string;
  streak: string;
  happening: TodayHappening | null;
  quest: TodayQuest | null;
  run: TodayRun | null;
  evening: TodayEvening | null;
  work: TodayWork | null;
  passing: TodayPassing | null;
  beaten: TodayBeaten | null;
}

const clock = (m: number): string => {
  const t = ((Math.floor(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

export function nextHappening(plan: readonly Happening[], now: number): TodayHappening | null {
  let best: Happening | null = null;
  for (const h of plan) {
    if (h.end <= now || !inTodayList(h.kind)) continue;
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

export interface Acts {
  fare: (p: Spot) => number | null;
  dist: (p: Spot) => string;
  marked: (id: string, p: Spot) => boolean;
}

function acts(id: string, p: Spot, a: Acts): string {
  const fare = a.fare(p);
  const far = fare !== null;
  return (
    `<span class="td-acts"><button type="button" data-a="map" data-id="${esc(id)}">${a.marked(id, p) ? "Clear marker" : `Show on map · ${esc(a.dist(p))}`}</button>` +
    (far ? `<button type="button" data-a="taxi" data-id="${esc(id)}">Taxi · €${fare}</button>` : "") +
    "</span>"
  );
}

const progress = (v = 0, n = 0): string => (n > 1 ? ` <small>${Math.min(v, n)} / ${n}</small>` : "");

export function renderToday(m: TodayModel, a: Acts): string {
  const goals = m.haveGoals
    ? m.goals
        .map((g) => {
          const desc = m.evening && g.done ? "" : `<span>${esc(g.desc)}</span>`;
          return `<li class="${g.done ? "done" : ""}"><b>${esc(g.name)}</b>${g.done ? "" : progress(g.v, g.n)}${desc}</li>`;
        })
        .join("")
    : `<li class="none"><span>Today's three appear once you are out on the fell.</span></li>`;
  const r = m.run;
  const run = r
    ? `<section><h3>Run of the day</h3><p><b>${esc(r.title)}</b> <span>${esc(r.course)}</span></p>` +
      (r.result
        ? `<p class="at">${esc(r.result)}</p><span class="td-acts"><button type="button" data-a="run">See the result</button></span></section>`
        : `<p class="at">${esc(r.rule)} Your first finished run counts.</p>${acts(r.id, r, a)}</section>`)
    : "";
  const b = m.beaten;
  const beaten = b
    ? `<section class="td-beaten"><h3>${esc(b.nick)} beat you</h3><p><b>${esc(b.title)}</b> <span>${esc(b.value)}, yours ${esc(b.mine)}</span></p>` +
      `<p class="at">${esc(b.how)}${b.more ? ` ${b.more} more on your phone.` : ""}</p>` +
      (b.spot ? acts(b.id, b.spot, a) : `<span class="td-acts"><button type="button" data-a="board" data-id="${esc(b.id)}">See the board</button></span>`) +
      "</section>"
    : "";
  const e = m.evening;
  const evening = e
    ? `<section><h3>Tonight</h3><p><b>${esc(e.title)}</b>${progress(e.v, e.n)}</p><p class="at">${esc(e.line)}</p>${acts(e.id, e, a)}</section>`
    : "";
  const w = m.evening || m.passing ? null : m.work;
  const work = w ? `<section class="td-work"><h3>Paid work</h3><p><b>${esc(w.title)}</b></p><p class="at">${esc(w.line)}</p>${acts(w.id, w, a)}</section>` : "";
  const t = m.passing;
  const passing = t
    ? `<section class="td-passing"><h3>${esc(t.when)}</h3><p><b>${esc(t.name)}</b></p><p class="at">${esc(t.line)}</p>${acts(t.id, t, a)}</section>`
    : "";
  const hap = m.happening
    ? `<section><h3>Next happening</h3><p><b>${esc(m.happening.title)}</b> <span>${esc(m.happening.when)}</span></p><p class="at">${esc(m.happening.place)}</p>${acts(m.happening.id, m.happening, a)}</section>`
    : "";
  const q =
    m.quest && ((!m.evening && !b) || m.quest.ready)
      ? `<section><h3>Nearest quest</h3><p><b>${esc(m.quest.name)}</b> <span>${m.quest.ready ? "is waiting for your report" : "needs a hand"}</span></p>${acts(m.quest.id, m.quest, a)}</section>`
      : "";
  return (
    `<header><h2>Today</h2><span>${m.haveGoals ? `new three in ${esc(m.left)}${m.streak ? ` · ${esc(m.streak)}` : ""}` : ""}</span></header>` +
    `<div class="td-all">${beaten}${passing}${work}<ul class="td-goals">${goals}</ul>${evening}${run}${hap}${q}</div><footer>${closeButton()}</footer>`
  );
}
