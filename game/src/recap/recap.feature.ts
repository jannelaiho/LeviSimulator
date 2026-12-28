import { defineFeature, type Handles } from "../features/context";
import { day as dayOf } from "../sim/state";
import type { SimState } from "../sim/types";
import { popCard, popCardOpen, racePlateUp } from "../ui/popCard";
import { StepAside } from "../today/stepAside";
import { newYearShowing } from "../season/newYearNow";
import { loadResults } from "../race/results";
import { cleanMark, recapOf, renderRecap, worthShowing, type DayMark, type Recap } from "./model";

declare module "../features/context" {
  interface Handles {
    recap: {
      show: (r?: Recap) => void;
      soFar(): void;
      sleptAt: ((s: SimState) => string | null) | null;
    };
  }
}

const KEY = "levi.recap.mark.";
const SHOW_S = 12;

const CSS = `
.recap{width:min(340px,calc(100vw - 24px));padding:12px 14px}
.recap h2{margin-bottom:8px}
.recap dl{display:flex;flex-wrap:wrap;gap:8px 22px;margin:0}
.recap dl div{display:flex;flex-direction:column-reverse}
.recap dd{margin:0;font:600 20px/1.1 var(--f-display);font-variant-numeric:tabular-nums}
.recap dt{color:var(--muted);font-size:var(--t-small)}
.recap p{margin:8px 0 0}
.recap .rc-line,.recap .rc-none{color:var(--muted)}
.recap footer{display:flex;gap:8px;justify-content:flex-end;margin-top:6px}
`;

const markOf = (s: SimState): DayMark => ({
  day: dayOf(s),
  money: s.stats.money,
  skied: s.record.distanceSkied,
  drinks: s.record.drinks,
  crashes: s.record.crashes,
});

export default defineFeature("recap", {
  after: ["profiles"],
  mount(ctx) {
    const profiles = ctx.get("profiles");
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const card = document.createElement("div");
    card.className = "recap pop-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Day recap");
    ctx.hud.root.append(card);

    const pop = popCard(card, SHOW_S);
    const hide = pop.hide;

    // one mark per character: each keeps its own counters, and the title screen's placeholder state never takes one
    let who = "";
    let mark: DayMark | null = null;
    const load = (id: string): DayMark | null => {
      try {
        return cleanMark(JSON.parse(localStorage.getItem(KEY + id) ?? "null"));
      } catch {
        return null;
      }
    };
    const keep = (m: DayMark, due: Recap | undefined): void => {
      mark = { ...m, due };
      try {
        localStorage.setItem(KEY + who, JSON.stringify(mark));
      } catch {}
    };

    const withRaces = (r: Recap): void => {
      const list = who ? loadResults(who).filter((x) => x.day === r.day) : [];
      if (list.length) r.races = list;
    };

    const aside = new StepAside();
    let byItself: Recap | null = null;
    let again = false;

    function show(r: Recap, title: string, auto: boolean): void {
      aside.opened(auto);
      card.innerHTML = renderRecap(r, title, !auto && !!ctx.maybe("yearcard")?.ready());
      card.onclick = (e) => {
        if ((e.target as HTMLElement).closest("button[data-a=close]")) hide();
        else if ((e.target as HTMLElement).closest("button[data-a=year]")) ctx.maybe("yearcard")?.show();
      };
      pop.show(auto);
    }

    function soFar(): void {
      const s = ctx.state();
      const r = (mark ? recapOf(mark, markOf(s)) : null) ?? { day: dayOf(s), skiedM: 0, drinks: 0, crashes: 0, money: 0 };
      withRaces(r);
      show(r, `Day ${dayOf(s)} so far`, false);
    }

    const handle: Handles["recap"] = {
      show: (r?: Recap) => show(r ?? { day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0 }, "Day recap", false),
      soFar,
      sleptAt: null,
    };
    // test and debug sessions jump the clock across days all the time: only a test that asks (?recaptest) gets the card
    const recapTest = /[?&](recaptest|notices)\b/.test(location.search);
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.playing) return;
      const s = f.state;
      const id = profiles.playing?.id ?? "";
      if (id !== who) {
        who = id;
        mark = load(id);
        hide();
      }
      const d = dayOf(s);
      if (!mark || d < mark.day || d > mark.day + 1) keep(markOf(s), mark?.due && d >= mark.due.day ? mark.due : undefined);
      else if (d > mark.day) {
        // a gap of more than one day (the save was away) is not one day's recap
        const r = recapOf(mark, markOf(s));
        const home = r ? handle.sleptAt?.(s) : null;
        if (r && home) r.home = home;
        if (r) withRaces(r);
        const worth = r && worthShowing(r) && (!ctx.debugOn || recapTest);
        keep(markOf(s), worth ? r : mark.due);
      }
      if (pop.isOpen() && ctx.ui.overlayOpen()) hide();
      if (!f.paused) aside.moved(f.pos.x, f.pos.z, f.dt, s.player.mode === "lift", ctx.maybe("net")?.chat.isOpen);
      if (pop.isOpen() && aside.gives()) {
        hide();
        if (mark && byItself && !mark.due && aside.mayReturn()) keep(mark, byItself), (again = true);
      }
      const due = mark?.due;
      if (!mark || !due || !f.active || popCardOpen() || ctx.ui.overlayOpen() || s.blackout || s.player.mode === "crashed" || newYearShowing()) return;
      if ((again ? !aside.still : aside.busy) || racePlateUp()) return;
      if (!again) aside.another();
      again = false;
      byItself = due;
      withRaces(due);
      show(due, `Day ${due.day}`, true);
      keep(mark, undefined);
    });
    ctx.debug("recap", { show: (r?: Recap) => show(r ?? { day: 1, skiedM: 4200, drinks: 3, crashes: 1, money: 45 }, "Day 1", false), hide });
    ctx.onDispose(() => (hide(), card.remove(), style.remove()));
    return handle;
  },
});
