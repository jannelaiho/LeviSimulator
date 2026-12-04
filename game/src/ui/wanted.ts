/** Wanted HUD: stars + pursuit state (top centre). Reads the sim's wanted state (src/sim/wanted.ts). */
import type { SimState } from "../sim";
import { wantedOf, wantedStars } from "../sim/wanted";

const CSS = `
.wanted{position:absolute;left:50%;top:14px;transform:translateX(-50%);padding:6px 16px 7px;text-align:center;pointer-events:none;transition:opacity .4s;min-width:150px}
.wanted .stars{font:800 24px system-ui,sans-serif;letter-spacing:4px;color:#ffd23a;text-shadow:0 0 8px rgba(255,190,40,.6),0 1px 2px #000}
.wanted .stars i{font-style:normal;color:rgba(255,255,255,.22);text-shadow:none}
.wanted .state{font:700 12px system-ui,sans-serif;letter-spacing:2px;text-transform:uppercase;color:#fff;opacity:.9}
.wanted.chase{animation:wantedflash .9s steps(2) infinite}
.wanted.chase .state{color:#ff6b6b}
.wanted.search .state{color:#9cc8ff}
.wanted.lost .state{color:#8be28b}
@keyframes wantedflash{0%{box-shadow:inset 0 -3px 0 #ff2b2b}50%{box-shadow:inset 0 -3px 0 #2a5cff}}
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
      cls = "chase";
      label = w!.talk ? "They want a word" : w!.unseen < 3 ? (s.player.mode === "drive" ? "Pursuit!" : "Chased!") : "Out of sight…";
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
