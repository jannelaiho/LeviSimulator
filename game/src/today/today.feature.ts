import { defineFeature } from "../features/context";
import { fmtLeft, msToReset } from "../daily/clock";
import { descOf, TPL_BY_ID } from "../daily/templates";
import { streakTag } from "../daily/streak";
import { driveOf, taxiFee } from "../sim/vehicle";
import { popCard } from "../ui/popCard";
import { inAirport } from "../airport/model";
import { nextHappening, renderToday, type Spot, type TodayModel } from "./model";

declare module "../features/context" {
  interface Handles {
    today: { show: (auto: boolean) => void };
  }
}

const SEEN_KEY = "levi.today.seen";
const ARRIVE_DELAY_S = 8;
const SHOW_S = 14;
const FAR_M = 120;

const CSS = `
.today{position:fixed;left:50%;top:max(14px,env(safe-area-inset-top));transform:translateX(-50%);z-index:55;width:min(380px,calc(100vw - 24px));
  box-sizing:border-box;max-height:calc(100vh - 28px);overflow-y:auto;padding:12px 14px 10px;background:var(--plate-solid);color:var(--paper);
  border-top:4px solid var(--sign);font:400 13px/1.35 var(--f-body);opacity:0;pointer-events:none;transition:opacity .6s}
.today.show{opacity:1;pointer-events:auto;transition:opacity .2s}
.today header{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px}
.today h2{margin:0;font:600 15px/1.2 var(--f-display)}
.today header span{color:var(--muted);font-size:12px}
.today h3{margin:10px 0 3px;font:600 12px/1 var(--f-display);color:var(--sign)}
.today p{margin:0}
.today p span,.today li span{color:var(--muted)}
.today .at{font-size:12px;color:var(--muted)}
.today ul{margin:0;padding:0;list-style:none}
.today li{display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline;padding:4px 0;border-top:1px solid var(--rule)}
.today li.done b{text-decoration:line-through;opacity:.6}
.today li span{flex-basis:100%;font-size:12px}
.today small{color:var(--muted);font-size:11px}
.today .td-acts{display:flex;flex-wrap:wrap;gap:6px;margin:5px 8px 0 0}
.today button{min-height:36px;padding:0 12px;border:1px solid var(--rule);background:transparent;color:var(--paper);font:600 12px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.today button:hover,.today button:focus-visible{background:var(--sign);color:var(--ink)}
.snd-panel .today-open{display:block;width:100%;margin:0 0 8px;min-height:36px;border:1px solid var(--rule);background:transparent;color:var(--paper);font:600 12px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.snd-panel .today-open:hover,.snd-panel .today-open:focus-visible{background:var(--sign);color:var(--ink)}
.today footer{display:flex;justify-content:flex-end;margin-top:8px}
`;

const ymd = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

const seenToday = (): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === ymd();
  } catch {
    return false;
  }
};
const markSeen = (): void => {
  try {
    localStorage.setItem(SEEN_KEY, ymd());
  } catch {}
};

export default defineFeature("today", {
  after: ["guide", "quests", "events"],
  mount(ctx) {
    const guide = ctx.get("guide");
    const quests = ctx.get("quests");
    const events = ctx.get("events");

    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const card = document.createElement("div");
    card.className = "today";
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
      return d < 1000 ? `${Math.round(d / 10) * 10} m away` : `${(d / 1000).toFixed(1)} km away`;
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
      };
    }

    // today's goals also sit in the phone's Quests app, so every task is in one list
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const goalsHtml = (): string => {
      const m = model();
      if (!m.haveGoals) return "";
      const rows = m.goals
        .map(
          (g) =>
            `<div class="rw${g.done ? " locked" : ""}"><span class="n">${g.done ? "✓ " : ""}${esc(g.name)}<br><small>${esc(g.desc)}${g.done ? "" : ` · ${g.v}/${g.n}`}</small></span></div>`,
        )
        .join("");
      return `<div class="ph-sec">Today's goals${m.streak ? ` · ${m.streak}` : ""}</div>${rows}`;
    };
    quests.sections.push(goalsHtml);
    ctx.onDispose(() => {
      const i = quests.sections.indexOf(goalsHtml);
      if (i >= 0) quests.sections.splice(i, 1);
    });

    let arrived = false;
    let waiting = false;

    function show(auto: boolean): void {
      arrived = true;
      markSeen();
      waiting = ctx.ui.overlayOpen();
      if (waiting) return;
      const m = model();
      const spots = new Map<string, { s: Spot; name: string; icon: string }>();
      if (m.happening)
        spots.set(m.happening.id, {
          s: m.happening,
          name: m.happening.title,
          icon: m.happening.icon,
        });
      if (m.quest) spots.set(m.quest.id, { s: m.quest, name: m.quest.name, icon: "!" });
      if (m.run) spots.set(m.run.id, { s: m.run, name: m.run.title, icon: "🏁" });
      card.innerHTML = renderToday(m, {
        fare,
        dist,
        marked: (id) => guide.isMarked(id),
      });
      card.onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-a]");
        if (!b) return;
        const a = b.dataset.a;
        const spot = spots.get(b.dataset.id ?? "");
        if (a === "close") return hide();
        if (a === "run") return (hide(), ctx.maybe("dayrun")?.showResult());
        if (!spot) return;
        hide();
        if (a === "map") {
          if (guide.isMarked(b.dataset.id!)) guide.clearWaypoint();
          else guide.setWaypoint({ id: b.dataset.id!, name: spot.name, icon: spot.icon }, spot.s);
        } else if (a === "taxi") guide.taxi({ id: b.dataset.id!, name: spot.name, icon: spot.icon }, spot.s);
      };
      pop.show(auto);
    }

    const panel = document.querySelector(".snd-panel .extra");
    if (panel) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "today-open";
      b.textContent = "Today: goals, next happening";
      b.addEventListener("click", () => show(false));
      panel.prepend(b);
    }

    let activeS = 0;
    ctx.onFrame("afterNpcs", (f) => {
      if (pop.isOpen() && ctx.ui.overlayOpen()) hide();
      if (waiting && f.active && !ctx.ui.overlayOpen()) return show(true);
      if (arrived || !f.active || inAirport(f.state)) return;
      activeS += f.dt;
      if (activeS < ARRIVE_DELAY_S || ctx.ui.overlayOpen()) return;
      activeS = 0;
      // the arrival steps show the card themselves when they are done
      if (ctx.maybe("arrival")?.now()) return;
      arrived = true;
      if (seenToday() || ctx.debugOn) return;
      show(true);
    });
    ctx.debug("today", { show: () => show(false), hide, model });
    ctx.onDispose(() => (hide(), card.remove(), style.remove()));
    return { show };
  },
});
