/** Brief desktop movement hints, and the full set while on the dog sled; touch keeps its existing context-sensitive controls. */
import { defineFeature } from "../features/context";
import { CONTEXT_HINTS_ENABLED, EQUIP_ENABLED, XC_ENABLED } from "../flags";
import { TOUCH } from "../ui/device";
import { actionHintRows } from "./actionRows";
import { hintMode, HintTimer, wholeRide, type HintMode } from "./mode";

interface ControlHints {
  showActions(standingE: boolean, e: string, q: string): { e: boolean; q: boolean };
  /** equipped controls: a fight has started; the guide shows the fight keys while it lasts (main.ts decides) */
  fight(on: boolean): void;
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
    after: ["wheels", "minigames", "conga", "join", "ride", "tours", "sledHill", "crime", "events", "interiors", "brawl"],
    mount(ctx) {
      if (TOUCH) return null;
      // equipped controls: skis live on C, which the bottom line no longer mentions
      const skisRow = EQUIP_ENABLED ? row("C", "Skis on / off") : "";
      const guides: Record<HintMode, string> = {
        walk: guide("On foot", row("W A S D", "Move") + row("Shift", "Run") + row("Space", "Jump") + skisRow),
        walkTired: guide("On foot", row("W A S D", "Move") + row("Shift", "Run")),
        inside: guide("On foot", row("W A S D", "Move") + row("Shift", "Run")),
        ski: guide("Skiing", row("W", "Pole / tuck") + row("A D", "Steer") + row("S", "Snowplough") + row("Space", "Jump") + skisRow),
        xc: guide("Cross-country", row("W", "Hold to ski") + row("A D", "Steer") + row("S", "Snowplough") + row("Space", "Hold to double-pole") + skisRow),
        lift: guide("Lift", row("Space", "Hold to fast-forward")),
      };
      const boardGuide = guide("Snowboarding", row("W", "Push") + row("A D", "Carve") + row("S", "Brake") + row("Space", "Jump") + skisRow);
      const huskyGuide = guide("Dog sled", row("W", "Kick") + row("A D", "Lean") + row("S / Space", "Brake") + row("Shift", "Run behind"));
      // equipped controls: every ride keeps its guide up for the whole ride, so the bottom line can drop its exits
      // (the E and Q rows come from the prompt through showActions, so they always say what the keys do now)
      const rideGuides = {
        reindeer: guide(
          "Reindeer",
          row("W", "Walk on / trot") + row("Shift", "Gallop") + row("A D", "Turn") + row("S", "Whoa / back up") + row("Space", "Jump"),
        ),
        sled: guide("Sled", row("W", "Push off") + row("A D", "Lean") + row("S", "Heels in") + row("Space", "Lie back / spin")),
        chairlift: guide("Lift", row("Space", "Hold to fast-forward")),
        seated: guide("Seated", ""),
        fight: guide(
          "Fight",
          row("Q", "Punch (empty hands)") +
            row("Hold Q", "Haymaker (empty hands)") +
            row("V", "Kick") +
            row("G", "Shove") +
            row("Hold G", "Guard") +
            row("Space", "Dodge (guarding)"),
        ),
      };
      let fightOn = false;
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
      let rendered: HintMode | "board" | "husky" | keyof typeof rideGuides | null = null;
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
          (!EQUIP_ENABLED && !!ride?.riding) ||
          (!!tours?.riding && !tours.huskyRiding) ||
          (!EQUIP_ENABLED && !!sled?.riding) ||
          !!crime.guns.drawn() ||
          events.karaoke.active ||
          interiors.bar.busy ||
          (brawl.guarding && !(EQUIP_ENABLED && fightOn));
        const mode = hintMode(frame.state, XC_ENABLED);
        const timed = timer.visible(frame.active ? mode : null, frame.clock);
        // the sled keeps its guide up for the whole ride, as the car does
        const husky = !!tours?.huskyRiding;
        const whole = EQUIP_ENABLED && !husky ? (fightOn ? "fight" : wholeRide(frame.state, !!ride?.riding, !!sled?.riding)) : null;
        const visible = (husky || !!whole || timed) && !blocked;
        const renderedMode = husky ? "husky" : (whole ?? (mode === "ski" && frame.state.drive?.skis?.kind === "board" ? "board" : mode));
        if (visible && renderedMode && renderedMode !== rendered) {
          base =
            renderedMode === "husky"
              ? huskyGuide
              : renderedMode === "board"
                ? boardGuide
                : renderedMode in rideGuides
                  ? rideGuides[renderedMode as keyof typeof rideGuides]
                  : guides[renderedMode as HintMode];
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
        fight(on: boolean) {
          fightOn = EQUIP_ENABLED && on;
        },
      };
    },
  },
);
