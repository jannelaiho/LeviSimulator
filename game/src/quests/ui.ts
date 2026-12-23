import { stripEmoji } from "../ui/theme";
import { escapeHtml } from "../ui/hud";
import { onTouch } from "../ui/touchTexts";

const CSS = `
.qt{margin-top:12px;padding-top:10px;border-top:1px solid var(--rule);font:400 12.5px/1.35 var(--f-body);pointer-events:auto;cursor:pointer;display:none}
.qt.show{display:block}
.qt-h{font:600 12px/1 var(--f-display);color:var(--good);display:flex;justify-content:space-between;gap:6px}
.qt-h span{color:var(--muted)}
.qt-t{font:600 19px/1.05 var(--f-display);margin-top:6px;color:var(--paper)}
.qt-s{color:var(--paper);margin-top:3px}
.qt-p{color:var(--sign);margin-top:2px;font-variant-numeric:tabular-nums}
.qt-w{color:var(--muted);margin-top:2px;font-size:11.5px}
.qt-x{color:var(--muted)!important;cursor:pointer;margin-left:auto}
.qt-x:hover{color:var(--bad)!important}
html:not(.calm) .qt.new .qt-s{animation:qt-new 1.4s}
@keyframes qt-new{0%{clip-path:inset(0 100% 0 0);color:var(--sign);animation-timing-function:linear}30%{clip-path:inset(0);color:var(--sign)}75%{clip-path:inset(0);color:var(--sign)}}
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
  private task = "";
  onClick: (() => void) | null = null;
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
    this.el.title = "Next quest";
    this.el.addEventListener("click", (e) => {
      e.stopPropagation();
      if ((e.target as HTMLElement).closest(".qt-x")) this.onQuit?.();
      else this.onClick?.();
    });
    this.el.addEventListener("animationend", () => this.el.classList.remove("new"));
    const tl = hudRoot.querySelector(".hud-tl");
    (tl ?? hudRoot).append(this.el);
  }

  set(v: TrackerView | null): void {
    const html = v
      ? `<div class="qt-h">${escapeHtml(onTouch(stripEmoji(v.header)))}<span class="qt-x" title="Quit this quest (Backspace)">quit</span></div><div class="qt-t">${escapeHtml(stripEmoji(v.title))}</div><div class="qt-s">${escapeHtml(onTouch(stripEmoji(v.step)))}</div>${v.prog ? `<div class="qt-p">${escapeHtml(v.prog)}</div>` : ""}${v.who ? `<div class="qt-w">${escapeHtml(v.who)}</div>` : ""}`
      : "";
    if (html === this.html) return;
    this.html = html;
    this.el.innerHTML = html;
    this.el.classList.toggle("show", !!v);
    // counters inside a step run on without writing it anew
    const task = v ? `${v.title}|${v.step}`.replace(/\d+/g, "") : "";
    if (task !== this.task) this.el.classList.toggle("new", !!task);
    this.task = task;
  }
}
