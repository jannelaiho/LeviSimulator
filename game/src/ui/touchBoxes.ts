import { TOUCH } from "./device";
import { Boxes } from "./clearSpot";

const EVERY_MS = 250;

export class TouchBoxes {
  readonly boxes = new Boxes();
  left = 0;
  top = 0;
  private measuredAt = -Infinity;

  update(origin: HTMLElement): void {
    if (!TOUCH) return;
    const now = performance.now();
    if (now - this.measuredAt < EVERY_MS) return;
    this.measuredAt = now;
    this.boxes.clear();
    const o = origin.getBoundingClientRect();
    this.left = o.left;
    this.top = o.top;
    for (const el of document.querySelectorAll<HTMLElement>(".tc.on .b, .tc.on .tc-e .tx, .tc.on .tc-stick, .ev-race")) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === "hidden") continue;
      this.boxes.add(r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top);
    }
  }
}
