import { defineFeature } from "../features/context";
import { dayOf, fmtLeft, msToReset } from "../daily/clock";
import { descOf, TPL_BY_ID } from "../daily/templates";
import { streakTag } from "../daily/streak";
import { driveOf, taxiFee } from "../sim/vehicle";
import { keyText } from "../ui/keyLayout";
import { allTimeOf } from "../scores/app";
import { popCard, popCardOpen, racePlateUp } from "../ui/popCard";
import { onTouch } from "../ui/touchTexts";
import { inAirport } from "../airport/model";
import { newYearShowing } from "../season/newYearNow";
import { StepAside } from "./stepAside";
import { nextHappening, renderToday, type Spot, type TodayBeaten, type TodayModel } from "./model";
import { escapeHtml } from "../ui/escapeHtml.ts";

declare module "../features/context" {
  interface Handles {
    today: { show: (auto: boolean) => void; due: () => boolean; isOpen: () => boolean };
  }
}

const SEEN_KEY = "levi.today.seen";
const ARRIVE_DELAY_S = 8;
const SHOW_S = 14;
const FAR_M = 120;
const HERE_M = 25;

const CSS = `
.today{width:min(380px,calc(100vw - 24px));padding:12px 14px}
@media (max-height:800px){html:not(.touch):has(.today.show) .hud-prompt{visibility:hidden}}
.today header{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px}
.today header span{color:var(--muted);font-size:var(--t-small)}
.today h3{margin:10px 0 3px;font:600 var(--t-small)/1 var(--f-display);color:var(--sign)}
.today p{margin:0}
.today p span,.today li span{color:var(--muted)}
.today .at{font-size:var(--t-small);color:var(--muted)}
.today ul{margin:0;padding:0;list-style:none}
.today li{display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline;padding:4px 0;border-top:1px solid var(--rule)}
.today li.done b{text-decoration:line-through;opacity:.6}
.today li span{flex-basis:100%;font-size:var(--t-small)}
.today small{color:var(--muted);font-size:var(--t-note)}
.today .td-acts{display:flex;flex-wrap:wrap;gap:6px;margin:5px 8px 0 0}
.today footer{display:flex;justify-content:flex-end;margin-top:8px}
@media (max-height:520px){
.today .td-all>section:first-child h3{margin-top:0}
.today section+.td-goals{margin-top:9px}
}
@media (max-height:520px) and (min-width:700px){
.today{width:min(520px,calc(100vw - 24px))}
.today .td-all{columns:2;column-gap:10px}
.today :is(section,li){break-inside:avoid}
.today li{padding:2px 0}
.today h3{margin-top:7px}
.today .td-acts{margin-right:0}
.today .td-acts button{padding:0 8px}
html.touch .today header{padding-right:36px}
}
@media (max-height:520px) and (max-width:699px){
.today{padding-top:8px}
.today header{margin-bottom:2px}
.today h3{margin-top:6px}
.today .td-acts{margin-top:3px}
}
@media (min-height:521px){
.today .td-all{display:flex;flex-direction:column}
.today :is(.td-goals,.td-beaten){order:-1}
}
`;

export default defineFeature("today", {
  after: ["guide", "quests", "events", "phone"],
  mount(ctx) {
    const guide = ctx.get("guide");
    const quests = ctx.get("quests");
    const events = ctx.get("events");

    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const card = document.createElement("div");
    card.className = "today pop-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Today");
    ctx.hud.root.append(card);

    const pop = popCard(card, SHOW_S);
    const hide = pop.hide;

    const fare = (p: Spot): number | null => {
      const s = ctx.state();
      const canRide = (s.player.mode === "walk" || s.player.mode === "ski") && !s.interior && !driveOf(s).taxi;
      if (!canRide || Math.hypot(p.x - s.player.x, p.z - s.player.z) <= FAR_M) return null;
      return taxiFee(s, s.player.x, s.player.z, p.x, p.z);
    };
    const dist = (p: Spot): string => {
      const s = ctx.state().player;
      const d = Math.hypot(p.x - s.x, p.z - s.z);
      if (d < HERE_M) return "close by";
      return d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
    };

    function model(): TodayModel {
      const s = ctx.state();
      const daily = ctx.maybe("daily");
      const st = daily?.status();
      const goals = (st?.list ?? []).map((g) => {
        const t = TPL_BY_ID.get(g.id);
        return {
          name: g.name,
          desc: t ? descOf(t, g.n) : "",
          n: g.n,
          v: g.v,
          done: g.done,
        };
      });
      const day = Math.floor(s.time / 1440) + 1;
      const plan = [...events.rules.around(s.time), ...events.rules.plan(day + 1)];
      const q = quests.nearestGiver(s);
      return {
        goals,
        haveGoals: !!st && st.day > 0,
        left: daily ? fmtLeft(msToReset(daily.now())) : "",
        streak: st ? streakTag(st.streak) : "",
        happening: nextHappening(plan, s.time),
        quest: q,
        run: ctx.maybe("dayrun")?.today() ?? null,
        evening: st?.all ? guide.tonight() : null,
        work: guide.workToday(),
        passing: guide.passing(),
        beaten: beaten(),
      };
    }

    function beaten(): TodayBeaten | null {
      const news = ctx.maybe("beaten");
      const list = news?.list() ?? [];
      if (!news || !list.length) return null;
      const [b] = list;
      const top = ctx.maybe("ghost")?.courses.find((c) => c.id === b.piste)?.pts[0];
      return {
        id: b.key,
        ...news.line(b),
        spot: top ? { x: top[0], z: top[1] } : null,
        how: b.def ? keyText(onTouch(b.def.how ?? "")) : "Their ghost races you from the top.",
        more: news.onPhone() ? list.length - 1 : 0,
      };
    }

    // today's goals also sit in the phone's Quests app, so every task is in one list
    const goalsHtml = (): string => {
      const m = model();
      if (!m.haveGoals) return "";
      const rows = m.goals
        .map(
          (g) =>
            `<div class="rw${g.done ? " locked" : ""}"><span class="n">${g.done ? "✓ " : ""}${escapeHtml(g.name)}<br><small>${escapeHtml(g.desc)}${g.done ? "" : ` · ${g.v}/${g.n}`}</small></span></div>`,
        )
        .join("");
      const e = m.evening;
      const tonight = e
        ? `<div class="rw"><span class="n">Tonight: ${escapeHtml(e.title)}<br><small>${escapeHtml(e.line)}${e.n ? ` · ${e.v}/${e.n}` : ""}</small></span></div>`
        : "";
      return `<div class="ph-sec">Today's goals${m.streak ? ` · ${m.streak}` : ""}</div>${rows}${tonight}`;
    };
    quests.sections.push(goalsHtml);
    ctx.onDispose(() => {
      const i = quests.sections.indexOf(goalsHtml);
      if (i >= 0) quests.sections.splice(i, 1);
    });

    const today = (): string => String(dayOf(ctx.maybe("daily")?.now() ?? Date.now()));
    const seenToday = (): boolean => {
      try {
        return localStorage.getItem(SEEN_KEY) === today();
      } catch {
        return false;
      }
    };
    const markSeen = (): void => {
      try {
        localStorage.setItem(SEEN_KEY, today());
      } catch {}
    };

    const raced = (ok: boolean): void => {
      if (!ok) ctx.toast("Their ghost did not come. Pick one under Piste ghosts on the phone.", "bad");
    };

    let arrived = false;
    let waiting: { auto: boolean } | null = null;
    const aside = new StepAside();

    const down = (): boolean => ctx.state().player.mode === "crashed" || !!ctx.state().blackout;
    const taken = (): boolean => (popCardOpen() && !pop.isOpen()) || newYearShowing() || racePlateUp() || down();

    function show(auto: boolean): void {
      arrived = true;
      waiting = ctx.ui.overlayOpen() || (auto && (aside.busy || taken())) ? { auto } : null;
      aside.opened(auto);
      if (waiting) return;
      markSeen();
      const m = model();
      const spots = new Map<string, { s: Spot; name: string; icon: string }>();
      if (m.happening)
        spots.set(m.happening.id, {
          s: m.happening,
          name: m.happening.title,
          icon: m.happening.icon,
        });
      if (m.quest) spots.set(m.quest.id, { s: m.quest, name: m.quest.name, icon: "!" });
      if (m.evening) spots.set(m.evening.id, { s: m.evening, name: m.evening.name, icon: m.evening.icon });
      if (m.work) spots.set(m.work.id, { s: m.work, name: m.work.name, icon: m.work.icon });
      if (m.passing) spots.set(m.passing.id, { s: m.passing, name: m.passing.name, icon: m.passing.icon });
      if (m.beaten?.spot) spots.set(m.beaten.id, { s: m.beaten.spot, name: m.beaten.title, icon: "🏁" });
      if (m.beaten) ctx.maybe("beaten")?.told();
      const rival = ctx.maybe("beaten")?.list()[0];
      if (m.run) spots.set(m.run.id, { s: m.run, name: m.run.title, icon: "🏁" });
      card.innerHTML = renderToday(m, {
        fare,
        dist,
        marked: (id, p) => guide.isMarked(id, p),
      });
      card.onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-a]");
        if (!b) return;
        const a = b.dataset.a;
        const spot = spots.get(b.dataset.id ?? "");
        if (a === "close") return hide();
        if (a === "run") return (hide(), ctx.maybe("dayrun")?.showResult());
        if (a === "board") return (hide(), ctx.get("phone").openAt("scores", allTimeOf(b.dataset.id ?? "")));
        if (!spot) return;
        hide();
        if (rival?.piste && rival.run && b.dataset.id === rival.key) void ctx.maybe("ghost")?.race(rival.piste, rival.run).then(raced);
        if (a === "map") {
          if (guide.isMarked(b.dataset.id!, spot.s)) guide.clearWaypoint();
          else guide.setWaypoint({ id: b.dataset.id!, name: spot.name, icon: spot.icon }, spot.s);
        } else if (a === "taxi") guide.taxi({ id: b.dataset.id!, name: spot.name, icon: spot.icon }, spot.s);
      };
      pop.show(auto);
    }

    let activeS = 0;
    const asPlayer = !ctx.debugOn || /[?&](today=1|notices)\b/.test(location.search);
    const due = (): boolean => (!arrived || !!waiting) && asPlayer && !seenToday();
    ctx.onFrame("afterNpcs", (f) => {
      if (pop.isOpen() && ctx.ui.overlayOpen()) hide();
      if (!f.paused) aside.moved(f.pos.x, f.pos.z, f.dt, f.state.player.mode === "lift", ctx.maybe("net")?.chat.isOpen);
      if (pop.isOpen() && aside.gives()) {
        hide();
        if (aside.mayReturn()) waiting = { auto: true };
      }
      if (waiting && f.active && !ctx.ui.overlayOpen() && (!waiting.auto || (aside.still && !taken()))) return show(waiting.auto);
      if (arrived || !f.active || inAirport(f.state)) return;
      activeS += f.dt;
      if (activeS < ARRIVE_DELAY_S || ctx.ui.overlayOpen()) return;
      activeS = 0;
      // the arrival steps show the card themselves when they are done
      if (ctx.maybe("arrival")?.firstDay()) return;
      const first = due();
      arrived = true;
      if (!first) return;
      show(true);
    });
    ctx.debug("today", { show: () => show(false), hide, model });
    ctx.onDispose(() => (hide(), card.remove(), style.remove()));
    return { show, due, isOpen: pop.isOpen };
  },
});
