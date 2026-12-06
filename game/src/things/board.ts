/**
 * (things) A readable notice board overlay: short, dry, useful notices (lift info, today's happenings, the weather,
 * the tourist avalanche warning). Closes with E / Esc / a tap or click anywhere on it. No HUD row of its own.
 */
import { TOUCH } from "../ui/device";

export interface BoardNotice {
  title: string;
  lines: { head: string; text: string }[];
  foot?: string;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export class BoardOverlay {
  private el: HTMLDivElement;
  private onKey = (e: KeyboardEvent) => {
    if (!this.isOpen) return;
    if (e.code === "Escape" || e.code === "KeyE") {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close();
    }
  };
  isOpen = false;
  /** when it was opened (performance.now): the E that opened it must not close it */
  private at = 0;
  onClose: (() => void) | null = null;

  constructor(root: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "things-board";
    this.el.style.cssText =
      "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,92vw);max-height:80vh;overflow:auto;" +
      "background:#f3ead6;color:#2a2318;border:10px solid #6b4a30;border-radius:6px;box-shadow:0 10px 40px rgba(0,0,0,.55);" +
      "padding:18px 22px;font:15px/1.4 system-ui,sans-serif;z-index:40;display:none;pointer-events:auto;cursor:pointer;";
    this.el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      this.close();
    });
    root.append(this.el);
    addEventListener("keydown", this.onKey, true);
  }

  open(n: BoardNotice): void {
    const rows = n.lines
      .map(
        (l) =>
          `<div style="margin:8px 0;padding:6px 8px;background:#fffaf0;border-left:4px solid #c9302c;box-shadow:1px 1px 0 rgba(0,0,0,.15)"><b>${esc(l.head)}</b><br>${esc(l.text)}</div>`,
      )
      .join("");
    this.el.innerHTML =
      `<div style="font:bold 20px/1.2 system-ui,sans-serif;letter-spacing:.04em;border-bottom:2px solid #6b4a30;padding-bottom:6px;margin-bottom:6px">${esc(n.title)}</div>${rows}` +
      `<div style="margin-top:10px;font-size:12px;opacity:.7">${esc(n.foot ?? "")} · ${TOUCH ? "Tap to close" : "<kbd>E</kbd> or <kbd>Esc</kbd> to close"}</div>`;
    this.el.style.display = "block";
    this.isOpen = true;
    this.at = performance.now();
  }

  close(): void {
    if (!this.isOpen) return;
    if (performance.now() - this.at < 150) return;
    this.isOpen = false;
    this.el.style.display = "none";
    this.onClose?.();
  }
}
