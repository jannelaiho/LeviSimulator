/** Quest tracker: a compact section under the intoxication bar (top-left HUD panel). Click to cycle quests. */
import { escapeHtml } from "../ui/hud";

const CSS = `
.qt{margin-top:9px;padding-top:8px;border-top:1px solid rgba(255,196,120,.18);font-size:12px;line-height:1.35;pointer-events:auto;cursor:pointer;display:none}
.qt.show{display:block}
.qt-h{font-size:10.5px;letter-spacing:.8px;text-transform:uppercase;color:#7dff6a;display:flex;justify-content:space-between;gap:6px}
.qt-h span{color:var(--muted);text-transform:none;letter-spacing:0}
.qt-t{font-weight:700;font-size:13px;margin-top:2px;color:#fff}
.qt-s{color:var(--text);margin-top:2px}
.qt-p{color:#ffd76a;margin-top:1px;font-variant-numeric:tabular-nums}
.qt-w{color:var(--muted);margin-top:2px;font-size:11px}
.qt-x{color:#ff9a8a!important;cursor:pointer;margin-left:auto}
.qt-x:hover{text-decoration:underline}
.qt.flash{animation:qtFlash 1.2s ease-out}
@keyframes qtFlash{0%{background:rgba(125,255,106,.35)}100%{background:transparent}}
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
      ? `<div class="qt-h">${escapeHtml(v.header)}<span class="qt-x" title="Quit this quest (Backspace)">✖ quit</span></div><div class="qt-t">${escapeHtml(v.title)}</div><div class="qt-s">▸ ${escapeHtml(v.step)}</div>${v.prog ? `<div class="qt-p">${escapeHtml(v.prog)}</div>` : ""}${v.who ? `<div class="qt-w">👥 ${escapeHtml(v.who)}</div>` : ""}`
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
