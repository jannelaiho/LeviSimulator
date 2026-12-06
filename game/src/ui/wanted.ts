/** Wanted HUD: stars + pursuit state (top centre). Reads the sim's wanted state (src/sim/wanted.ts). */
import type { SimState } from "../sim";
import { policeSee, wantedOf, wantedStars } from "../sim/wanted"; // (policeintel) policeSee

const CSS = `
.wanted{position:absolute;left:50%;top:16px;transform:translateX(-50%);padding:6px 16px 6px;text-align:center;pointer-events:none;transition:opacity .4s;min-width:150px}
.wanted .stars{font:700 26px/1 var(--f-display);letter-spacing:5px;color:var(--sign)}
.wanted .stars i{font-style:normal;color:rgba(244,241,232,.22)}
.wanted .state{font:600 12px/1 var(--f-display);letter-spacing:.14em;text-transform:uppercase;color:var(--paper);margin-top:3px}
.wanted.chase{animation:wantedflash .9s steps(2) infinite}
.wanted.chase .state{color:var(--bad)}
.wanted.search .state{color:var(--muted)}
.wanted.search .stars{opacity:.55} /* (policeintel) steady + dimmed: searching, not seeing you */
.wanted.lost .state{color:var(--good)}
@keyframes wantedflash{0%{box-shadow:inset 0 -3px 0 var(--bad)}50%{box-shadow:inset 0 -3px 0 var(--info)}}
`;

export class WantedHud {
  private root: HTMLDivElement;
  private stars: HTMLDivElement;
  private state: HTMLDivElement;
  private last = "";

  constructor(parent: HTMLElement) {
    if (!document.getElementById("wanted-css")) {
      const st = document.createElement("style");
      st.id = "wanted-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.root = document.createElement("div");
    this.root.className = "panel wanted";
    this.root.style.display = "none";
    this.stars = document.createElement("div");
    this.stars.className = "stars";
    this.state = document.createElement("div");
    this.state.className = "state";
    this.root.append(this.stars, this.state);
    parent.append(this.root);
  }

  update(s: SimState, visible: boolean): void {
    const n = wantedStars(s);
    const w = (s as SimState & { wanted?: unknown }).wanted ? wantedOf(s) : null;
    const phase = w ? w.phase : "none";
    let label = "";
    let cls = "";
    if (phase === "chase") {
      // (policeintel) pulsing only while they actually see you; on their way / lost sight = steady
      const sees = policeSee(s);
      cls = sees ? "chase" : "search";
      label =
        w!.talk && sees ? "They want a word" : sees ? (s.player.mode === "drive" ? "Pursuit!" : "Chased!") : w!.spotted ? "Out of sight…" : "On their way…";
    } else if (phase === "search") {
      cls = "search";
      label = s.player.mode === "inside" ? "Searching… (they're outside)" : "Searching…";
    } else if (phase === "lost") {
      cls = "lost";
      label = "Lost them";
    } else if (n > 0) label = "Wanted";
    const show = visible && (n > 0 || phase !== "none");
    const key = `${show}|${n}|${cls}|${label}`;
    if (key === this.last) return;
    this.last = key;
    this.root.style.display = show ? "" : "none";
    if (!show) return;
    this.root.className = `panel wanted ${cls}`;
    const k = Math.max(0, Math.min(3, phase === "lost" ? 0 : n));
    this.stars.innerHTML = "★".repeat(k) + `<i>${"★".repeat(3 - k)}</i>`;
    this.state.textContent = label;
  }
}
