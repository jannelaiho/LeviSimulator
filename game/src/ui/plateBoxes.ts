import { PHONE, TOUCH } from "./device";
import { Boxes } from "./clearSpot";

const EVERY_MS = 250;
const FADED = 0.05;
const TOUCH_PARTS = ".tc.on .b, .tc.on .tc-e .tx, .tc.on .tc-stick, .ev-race, .sub-line, .drv-heat, .drv-police, .wanted, .clock-plate, .toast";
const PLATES =
  ".panel, .minimap, .context-guide, .drv-controls, .drv-ring, .ev-race, .snd-btn, .vc-chip, .so-line, .sub-line, .net-chat.open, .net-chat:not(.open) .ln, .net-chat-in, .gun-ammo, .hunt-lic, .clock-plate, .mm2-zoom, .xc-hud, .snd-panel, .vc-hint, .vc-share, .vc-zoomb, .nt-ban, .pop-card, .ph, .vc-pip";
const SELECTOR = [".gun-keep", TOUCH && TOUCH_PARTS, !PHONE && PLATES].filter(Boolean).join(", ");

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
    for (const el of document.querySelectorAll<HTMLElement>(SELECTOR)) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const css = getComputedStyle(el);
      if (css.visibility === "hidden" || Number(css.opacity) < FADED) continue;
      this.boxes.add(r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top);
    }
  }
}
