/** Quest tracker: a compact section under the intoxication bar (top-left HUD panel). Click to cycle quests. */
import { stripEmoji } from "../ui/theme";
import { escapeHtml } from "../ui/hud";

const CSS = `
.qt{margin-top:12px;padding-top:10px;border-top:1px solid var(--rule);font:400 12.5px/1.35 var(--f-body);pointer-events:auto;cursor:pointer;display:none}
.qt.show{display:block}
.qt-h{font:600 12px/1 var(--f-display);letter-spacing:.1em;text-transform:uppercase;color:var(--good);display:flex;justify-content:space-between;gap:6px}
.qt-h span{color:var(--muted)}
.qt-t{font:700 19px/1.05 var(--f-display);letter-spacing:.02em;text-transform:uppercase;margin-top:6px;color:var(--paper)}
.qt-s{color:var(--paper);margin-top:3px}
.qt-p{color:var(--sign);margin-top:2px;font-variant-numeric:tabular-nums}
.qt-w{color:var(--muted);margin-top:2px;font-size:11.5px}
.qt-x{color:var(--muted)!important;cursor:pointer;margin-left:auto}
.qt-x:hover{color:var(--bad)!important}
.qt.flash{animation:qtFlash 1.2s ease-out}
@keyframes qtFlash{0%{background:rgba(95,202,126,.35)}100%{background:transparent}}
`;

export interface TrackerView {
  header: string;
  title: string;
  step: string;
  prog: string;
  who: string;
}

export class QuestTracker {
  readonly el: HTMLDivElement;
  private html = "";
  onClick: (() => void) | null = null;
  /** the "✖ quit" link in the header */
  onQuit: (() => void) | null = null;

  constructor(hudRoot: HTMLElement) {
    if (!document.getElementById("qt-css")) {
      const st = document.createElement("style");
      st.id = "qt-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.el = document.createElement("div");
    this.el.className = "qt";
    this.el.title = "Click to cycle quests";
    this.el.addEventListener("click", (e) => {
      e.stopPropagation();
      if ((e.target as HTMLElement).closest(".qt-x")) this.onQuit?.();
      else this.onClick?.();
    });
    const tl = hudRoot.querySelector(".hud-tl");
    (tl ?? hudRoot).append(this.el);
  }

  set(v: TrackerView | null): void {
    const html = v
      ? `<div class="qt-h">${escapeHtml(stripEmoji(v.header))}<span class="qt-x" title="Quit this quest (Backspace)">quit</span></div><div class="qt-t">${escapeHtml(stripEmoji(v.title))}</div><div class="qt-s">${escapeHtml(stripEmoji(v.step))}</div>${v.prog ? `<div class="qt-p">${escapeHtml(v.prog)}</div>` : ""}${v.who ? `<div class="qt-w">${escapeHtml(v.who)}</div>` : ""}`
      : "";
    if (html === this.html) return;
    this.html = html;
    this.el.innerHTML = html;
    this.el.classList.toggle("show", !!v);
  }

  flash(): void {
    this.el.classList.remove("flash");
    void this.el.offsetWidth;
    this.el.classList.add("flash");
  }
}
