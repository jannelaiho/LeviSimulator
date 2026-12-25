import { PHONE, TOUCH } from "./device";
import { Boxes } from "./clearSpot";

const EVERY_MS = 250;
const FADED = 0.05;
const TOUCH_PARTS =
  ".tc.on .b, .tc.on .tc-e .tx, .tc.on .tc-stick, .ev-race, .sub-line, .drv-heat, .drv-police, .wanted, .clock-plate, .toast, .nt-ban, .minimap, .so-line";
const PLATES =
  ".panel, .minimap, .context-guide, .drv-controls, .drv-ring, .ev-race, .snd-btn, .vc-chip, .so-line, .sub-line, .net-chat.open, .net-chat:not(.open) .ln, .net-chat-in, .gun-ammo, .hunt-lic, .clock-plate, .mm2-zoom, .xc-hud, .snd-panel, .vc-hint, .vc-share, .vc-zoomb, .nt-ban, .pop-card, .ph, .vc-pip";
const PHONE_PLATES = ".minimap, .net-chat.open, .net-chat:not(.open) .ln";
const SELECTOR = [".gun-keep", TOUCH && TOUCH_PARTS, PHONE ? PHONE_PLATES : PLATES].filter(Boolean).join(", ");

const inView = new Boxes();
let measuredAt = -Infinity;
let measures = 0;

function measure(): void {
  const now = performance.now();
  if (now - measuredAt < EVERY_MS) return;
  measuredAt = now;
  measures++;
  inView.clear();
  for (const el of document.querySelectorAll<HTMLElement>(SELECTOR)) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const css = getComputedStyle(el);
    if (css.visibility === "hidden" || Number(css.opacity) < FADED) continue;
    inView.add(r.left, r.top, r.right, r.bottom);
  }
}

/** The plates in sight, from the corner of one layer. Every layer shares one reading of the page. */
export class PlateBoxes {
  readonly boxes = new Boxes();
  left = 0;
  top = 0;
  private read = 0;

  update(origin: HTMLElement): void {
    measure();
    if (this.read === measures) return;
    this.read = measures;
    const o = origin.getBoundingClientRect();
    this.left = o.left;
    this.top = o.top;
    this.boxes.clear();
    const { at, n } = inView;
    for (let i = 0; i < n * 4; i += 4) this.boxes.add(at[i] - o.left, at[i + 1] - o.top, at[i + 2] - o.left, at[i + 3] - o.top);
  }
}
