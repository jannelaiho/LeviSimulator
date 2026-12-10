/** Brief desktop movement hints, and the full set while on the dog sled; touch keeps its existing context-sensitive controls. */
import { defineFeature } from "../features/context";
import { CONTEXT_HINTS_ENABLED, XC_ENABLED } from "../flags";
import { TOUCH } from "../ui/device";
import { actionHintRows } from "./actionRows";
import { hintMode, HintTimer, type HintMode } from "./mode";

interface ControlHints {
  showActions(standingE: boolean, e: string, q: string): { e: boolean; q: boolean };
}

declare module "../features/context" {
  interface Handles {
    controlHints: ControlHints | null;
  }
}

const CSS = `
.context-guide{position:absolute;right:16px;top:32%;transform:translateY(-50%);padding:9px 11px;color:var(--paper);background:rgba(17,22,28,.48);border:1px solid rgba(244,241,232,.16);border-radius:6px;opacity:0;transition:opacity .5s;pointer-events:none;font:500 11px/1.6 var(--f-body)}
.context-guide-title{font:600 10px/1.2 var(--f-display);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-bottom:5px}
.context-guide-row{display:flex;align-items:center;gap:7px;white-space:nowrap}
.context-guide-row kbd{min-width:27px;padding:1px 4px 0;box-sizing:border-box;text-align:center;background:rgba(244,241,232,.12);border-radius:3px;color:var(--paper);font:600 10px/1.5 var(--f-display)}
html.touch .context-guide{display:none!important}
`;
const row = (key: string, label: string) => `<div class="context-guide-row"><kbd>${key}</kbd>${label}</div>`;
const guide = (title: string, rows: string) => `<div class="context-guide-title">${title}</div>${rows}`;
const actionGuide = (e: string, q: string) => {
  const eRows = actionHintRows(e, "E");
  const qRows = actionHintRows(q, "Q");
  let html = "";
  for (const hint of eRows) html += row(hint.key, hint.label);
  for (const hint of qRows) html += row(hint.key, hint.label);
  return { html, e: eRows.length > 0, q: qRows.length > 0 };
};

export default defineFeature(
  "controlHints",
  CONTEXT_HINTS_ENABLED && {
    after: ["wheels", "minigames", "conga", "join", "ride", "tours", "sledHill", "crime", "events", "interiors", "brawl", "cards"],
    mount(ctx) {
      if (TOUCH) return null;
      const guides: Record<HintMode, string> = {
        walk: guide("On foot", row("W A S D", "Move") + row("Shift", "Run") + row("Space", "Jump")),
        walkTired: guide("On foot", row("W A S D", "Move") + row("Shift", "Run")),
        inside: guide("On foot", row("W A S D", "Move") + row("Shift", "Run")),
        ski: guide("Skiing", row("W", "Pole / tuck") + row("A D", "Steer") + row("S", "Snowplough") + row("Space", "Jump")),
        xc: guide("Cross-country", row("W", "Stride") + row("A D", "Steer") + row("S", "Snowplough") + row("Space", "Double-pole")),
        lift: guide("Lift", row("Space", "Hold to fast-forward")),
      };
      const boardGuide = guide("Snowboarding", row("W", "Push") + row("A D", "Carve") + row("S", "Brake") + row("Space", "Jump"));
      const huskyGuide = guide("Dog sled", row("W", "Kick") + row("A D", "Lean") + row("S / Space", "Brake") + row("Shift", "Run behind"));
      const style = document.createElement("style");
      style.textContent = CSS;
      document.head.append(style);
      const root = document.createElement("div");
      root.className = "context-guide";
      root.setAttribute("aria-label", "Movement controls");
      root.setAttribute("aria-hidden", "true");
      ctx.hud.root.append(root);
      const timer = new HintTimer();
      const wheels = ctx.get("wheels");
      const minigames = ctx.get("minigames");
      const conga = ctx.get("conga");
      const join = ctx.get("join");
      const ride = ctx.get("ride");
      const tours = ctx.get("tours");
      const sled = ctx.get("sledHill");
      const crime = ctx.get("crime");
      const events = ctx.get("events");
      const interiors = ctx.get("interiors");
      const brawl = ctx.get("brawl");
      const cards = ctx.get("cards");
      let rendered: HintMode | "board" | "husky" | null = null;
      let shown = false;
      let base = "";
      let actions = "";
      ctx.onFrame("afterRemotes", (frame) => {
        const blocked =
          !frame.active ||
          !ctx.controls.enabled ||
          ctx.ui.overlayOpen() ||
          wheels.isOpen ||
          !!minigames.current ||
          conga.active ||
          !!join?.busy ||
          !!ride?.riding ||
          (!!tours?.riding && !tours.huskyRiding) ||
          !!sled?.riding ||
          !!crime.guns.drawn() ||
          events.karaoke.active ||
          interiors.bar.busy ||
          !!cards?.overlayOpen ||
          brawl.guarding;
        const mode = hintMode(frame.state, XC_ENABLED);
        const timed = timer.visible(frame.active ? mode : null, frame.clock);
        // the sled keeps its guide up for the whole ride, as the car does
        const husky = !!tours?.huskyRiding;
        const visible = (husky || timed) && !blocked;
        const renderedMode = husky ? "husky" : mode === "ski" && frame.state.drive?.skis?.kind === "board" ? "board" : mode;
        if (visible && renderedMode && renderedMode !== rendered) {
          base = renderedMode === "husky" ? huskyGuide : renderedMode === "board" ? boardGuide : guides[renderedMode];
          actions = "";
          root.innerHTML = base;
          rendered = renderedMode;
        }
        if (visible !== shown) {
          root.style.opacity = visible ? ".68" : "0";
          root.setAttribute("aria-hidden", visible ? "false" : "true");
          shown = visible;
        }
      });
      ctx.onDispose(() => {
        root.remove();
        style.remove();
      });
      return {
        showActions(standingE: boolean, e: string, q: string) {
          const eHtml = shown && standingE ? e : "";
          const qHtml = shown ? q : "";
          const next = actionGuide(eHtml, qHtml);
          if (next.html !== actions) {
            actions = next.html;
            root.innerHTML = base + actions;
          }
          return { e: next.e, q: next.q };
        },
      };
    },
  },
);
