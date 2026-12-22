import { TOUCH } from "./device";
import { Boxes } from "./clearSpot";

const EVERY_MS = 250;
const PLATES = TOUCH
  ? ".tc.on .b, .tc.on .tc-e .tx, .tc.on .tc-stick, .ev-race"
  : ".hud-tl, .minimap, .snd-btn, .hud-prompt, .toasts .toast, .ev-panel.show:not(.ev-mirror)";

export class PlateBoxes {
  readonly boxes = new Boxes();
  left = 0;
  top = 0;
  private measuredAt = -Infinity;

  update(origin: HTMLElement): void {
    const now = performance.now();
    if (now - this.measuredAt < EVERY_MS) return;
    this.measuredAt = now;
    this.boxes.clear();
    const o = origin.getBoundingClientRect();
    this.left = o.left;
    this.top = o.top;
    for (const el of document.querySelectorAll<HTMLElement>(PLATES)) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === "hidden") continue;
      this.boxes.add(r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top);
    }
  }
}
