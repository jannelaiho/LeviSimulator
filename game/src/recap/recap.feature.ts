/**
 * The end-of-day recap: when an in-game day ends (the clock passes midnight, or the player sleeps) a small card says
 * what that day held: distance skied, drinks, crashes and money made or spent. It fades by itself, closes with Esc,
 * and is also one tap away in the settings panel for the day so far. Nothing leaves the browser: the day's starting
 * counters are kept in localStorage and compared with the live ones.
 */
import { defineFeature, type Handles } from "../features/context";
import { day as dayOf } from "../sim/state";
import type { SimState } from "../sim/types";
import { closeAudioSettings } from "../ui/audioSettings";
import { loadResults } from "../race/results";
import { cleanMark, recapOf, renderRecap, worthShowing, type DayMark, type Recap } from "./model";

declare module "../features/context" {
  interface Handles {
    recap: {
      show: (r?: Recap) => void;
      /** set by a feature that has places to sleep of the player's own: names the one the player is in bed at */
      sleptAt: ((s: SimState) => string | null) | null;
    };
  }
}

const KEY = "levi.recap.mark.";
const SHOW_S = 12;

const CSS = `
.recap{position:fixed;left:50%;top:max(14px,env(safe-area-inset-top));transform:translateX(-50%);z-index:55;width:min(340px,calc(100vw - 24px));
  box-sizing:border-box;padding:12px 14px 10px;background:var(--plate-solid);color:var(--paper);border-top:4px solid var(--sign);
  font:400 13px/1.35 var(--f-body);opacity:0;pointer-events:none;transition:opacity .6s}
.recap.show{opacity:1;pointer-events:auto;transition:opacity .2s}
.recap h2{margin:0 0 8px;font:600 15px/1.2 var(--f-display)}
.recap dl{display:flex;flex-wrap:wrap;gap:8px 22px;margin:0}
.recap dl div{display:flex;flex-direction:column-reverse}
.recap dd{margin:0;font:600 20px/1.1 var(--f-display);font-variant-numeric:tabular-nums}
.recap dt{color:var(--muted);font-size:12px}
.recap p{margin:8px 0 0}
.recap .rc-line,.recap .rc-none{color:var(--muted)}
.recap footer{display:flex;justify-content:flex-end;margin-top:6px}
.recap button{min-height:36px;padding:0 12px;border:1px solid var(--rule);background:transparent;color:var(--paper);font:600 12px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.recap button:hover,.recap button:focus-visible{background:var(--sign);color:var(--ink)}
.snd-panel .recap-open{display:block;width:100%;margin:0 0 8px;min-height:36px;border:1px solid var(--rule);background:transparent;color:var(--paper);font:600 12px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.snd-panel .recap-open:hover,.snd-panel .recap-open:focus-visible{background:var(--sign);color:var(--ink)}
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
    card.className = "recap";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Day recap");
    ctx.hud.root.append(card);

    let open = false;
    let fadeT = 0;
    let hover = false;
    card.addEventListener("pointerenter", () => (hover = true));
    card.addEventListener("pointerleave", () => (hover = false));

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
    const keep = (m: DayMark): void => {
      mark = m;
      try {
        localStorage.setItem(KEY + who, JSON.stringify(m));
      } catch {}
    };

    /** adds the races the character finished on the recap's day */
    const withRaces = (r: Recap): void => {
      const list = who ? loadResults(who).filter((x) => x.day === r.day) : [];
      if (list.length) r.races = list;
    };

    function hide(): void {
      open = false;
      clearTimeout(fadeT);
      card.classList.remove("show");
      card.replaceChildren();
    }

    function show(r: Recap, title: string, auto: boolean): void {
      closeAudioSettings();
      card.innerHTML = renderRecap(r, title);
      card.onclick = (e) => {
        if ((e.target as HTMLElement).closest("button[data-a=close]")) hide();
      };
      open = true;
      hover = false;
      card.classList.add("show");
      clearTimeout(fadeT);
      if (auto) {
        const wait = (): void => {
          if (hover) fadeT = window.setTimeout(wait, 1500);
          else hide();
        };
        fadeT = window.setTimeout(wait, SHOW_S * 1000);
      }
    }

    addEventListener(
      "keydown",
      (e) => {
        if (open && e.code === "Escape") {
          e.stopImmediatePropagation();
          hide();
        }
      },
      true,
    );

    const panel = document.querySelector(".snd-panel .extra");
    if (panel) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "recap-open";
      b.textContent = "Day so far: skied, drinks, money";
      b.addEventListener("click", () => {
        const s = ctx.state();
        const r = (mark ? recapOf(mark, markOf(s)) : null) ?? { day: dayOf(s), skiedM: 0, drinks: 0, crashes: 0, money: 0 };
        withRaces(r);
        show(r, `Day ${dayOf(s)} so far`, false);
      });
      panel.prepend(b);
    }

    const handle: Handles["recap"] = {
      show: (r?: Recap) => show(r ?? { day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0 }, "Day recap", false),
      sleptAt: null,
    };
    // test and debug sessions jump the clock across days all the time: only a test that asks (?recaptest) gets the card
    const recapTest = /[?&]recaptest\b/.test(location.search);
    let pending: Recap | null = null;
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.playing) return;
      const s = f.state;
      const id = profiles.playing?.id ?? "";
      if (id !== who) {
        who = id;
        mark = load(id);
        pending = null;
        hide();
      }
      const d = dayOf(s);
      if (!mark || d < mark.day || d > mark.day + 1) keep(markOf(s));
      else if (d > mark.day) {
        // a gap of more than one day (the save was away) is not one day's recap
        const r = recapOf(mark, markOf(s));
        const home = r ? handle.sleptAt?.(s) : null;
        if (r && home) r.home = home;
        if (r) withRaces(r);
        if (r && worthShowing(r) && (!ctx.debugOn || recapTest)) pending = r;
        keep(markOf(s));
      }
      if (open && ctx.ui.overlayOpen()) hide();
      if (!pending || !f.active || open || ctx.ui.overlayOpen() || s.blackout || s.player.mode === "crashed") return;
      show(pending, `Day ${pending.day}`, true);
      pending = null;
    });
    ctx.debug("recap", { show: (r?: Recap) => show(r ?? { day: 1, skiedM: 4200, drinks: 3, crashes: 1, money: 45 }, "Day 1", false), hide });
    ctx.onDispose(() => (hide(), card.remove(), style.remove()));
    return handle;
  },
});
