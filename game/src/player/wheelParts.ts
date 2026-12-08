/**
 * What the tabbed wheel (src/player/tabWheel.ts) draws with: the host it is given, line icons, short labels, the shared
 * styles and the sizing for desktop and phone. No behaviour of its own.
 */
import type { SimState } from "../sim";
import type { RadialWheel, WheelGeometry, WheelSlot } from "../ui/radialWheel";
import { ICON, svg } from "../ui/touch";
import { EMOTES } from "./emotes";

/** id: what it is, where a label changes with its state (a gun: "gun:rifle"); what: the inventory entry it drops (src/drops) */
export type WheelEntry = WheelSlot & { run?: () => void; id?: string; what?: string; showWhenDisabled?: boolean };

/** the key that drops the highlighted thing while the gear wheel is open */
export const DROP_KEY = "KeyG";

export interface TabWheelHost {
  hudRoot: HTMLElement;
  getState(): SimState;
  /** the equipment slots: the fixed ones first, then what is in the pockets */
  gear(s: SimState): WheelEntry[];
  /** how many of gear() are the fixed slots */
  fixedCount: number;
  /** the emotes, then their extras (pee, conga) */
  emotes(s: SimState): WheelEntry[];
  canEmote(s: SimState): boolean;
  canGear(s: SimState): boolean;
  /** the emote playing now (0 = none) */
  playing(): number;
  /** false while the wheel is open: no walking or punching while choosing */
  setInput(on: boolean): void;
  /** one entry per gun you own (draw / swap to / sling it), stacked in one slot */
  guns(s: SimState): WheelEntry[];
  /** dropping an entry's thing (WheelEntry.what): whether it can go now, and drop it */
  canDrop(what: string): boolean;
  drop(what: string): void;
}

/** desktop: the smallest wheel, px, and what is kept free above and below it */
const DESKTOP_MIN = 400;
const DESKTOP_ROOM = 64;
/** touch: margins round the wheel, px (inside the safe area), and the gap kept to the × and the money plate */
const TOUCH_SIDE = 10;
const TOUCH_TOP = 6;
const TOUCH_CLEAR = 6;
/** the touch × (src/ui/touch.ts .tc-x): its lower right corner from the safe area's top left, px; it only shows once the wheel is open */
const X_BTN = 60;
/** slot text width, px: most of the room between neighbours, within reason */
const SLOT_MIN = 54;
const SLOT_MAX = 120;

/** line icons for what the touch set has none of (the HUD is emoji-free) */
export const EXTRA_ICON = {
  wave: svg(
    '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8.5c0 3.8-2.4 6.5-5.8 6.5-2.4 0-3.8-1.2-5-3.2L4.3 14a1.5 1.5 0 0 1 2.6-1.5zM19.5 2.5c1.2.8 2 2 2.2 3.5"/>',
  ),
  point: svg('<path d="M3 12h14M12 6.5l5.5 5.5-5.5 5.5"/>'),
  dance: svg('<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  cheer: svg('<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"/>'),
  palm: svg('<circle cx="12" cy="12" r="9"/><path d="M8.5 15.5h7M7 9l4 2M17 9l-4 2"/>'),
  shrug: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>'),
  toast: svg('<path d="M4 4h6l-1 9H5zM14 4h6l-1 9h-4zM7 13v6M17 13v6M5 19h4M15 19h4"/>'),
  worm: svg('<path d="M2 14c2.5-5 5-5 7.5 0s5 5 7.5 0 3-4 5-2"/>'),
  drop: svg('<path d="M12 3c3.5 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.5 6-11z"/>'),
  conga: svg(
    '<circle cx="5" cy="8" r="2"/><circle cx="12" cy="8" r="2"/><circle cx="19" cy="8" r="2"/><path d="M3 20v-6l2-2 2 2v6M10 20v-6l2-2 2 2v6M17 20v-6l2-2 2 2v6"/>',
  ),
  spark: svg('<path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19"/>'),
  lamp: svg('<path d="M4 9h7v6H4zM11 10l9-4v12l-9-4"/>'),
  binoc: svg('<circle cx="6.5" cy="15" r="4"/><circle cx="17.5" cy="15" r="4"/><path d="M10.5 15h3M5 11l2-7h3l1 7M19 11l-2-7h-3l-1 7"/>'),
  wallet: svg('<path d="M3 7h16v12H3zM3 7l12-3v3M15 12h4v3h-4z"/>'),
  card: svg('<rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M3 10h18"/>'),
  flame: svg(
    '<path d="M12 21c-4 0-6-2.6-6-6 0-4 4-6 4-11 3 2 8 6 8 11 0 3.4-2 6-6 6zM12 21c-1.6 0-2.5-1.2-2.5-2.6 0-1.8 2.5-3.4 2.5-3.4s2.5 1.6 2.5 3.4c0 1.4-.9 2.6-2.5 2.6z"/>',
  ),
};
const EMOTE_ICON = [
  EXTRA_ICON.wave,
  EXTRA_ICON.point,
  EXTRA_ICON.dance,
  EXTRA_ICON.cheer,
  EXTRA_ICON.palm,
  EXTRA_ICON.shrug,
  EXTRA_ICON.toast,
  EXTRA_ICON.worm,
];
const EMOTE_NAMES = new Map(EMOTES.map((d, i) => [d.name, i]));
/** pockets, the conga and pee: in hand / switched on / under way */
export const HELD_LABEL = /^(Headlamp off|Lower the binoculars|Zip up|Stop the conga|Leave the conga)$/;

export function pocketIcon(label: string): string {
  const l = label.toLowerCase();
  if (/thermos|sausage|pulla/.test(l)) return ICON.drink;
  if (/firecracker|rocket/.test(l)) return EXTRA_ICON.spark;
  if (/headlamp/.test(l)) return EXTRA_ICON.lamp;
  if (/binocular/.test(l)) return EXTRA_ICON.binoc;
  if (/sled/.test(l)) return ICON.sled;
  if (/wallet/.test(l)) return EXTRA_ICON.wallet;
  if (/pass/.test(l)) return EXTRA_ICON.card;
  if (/warmer/.test(l)) return EXTRA_ICON.flame;
  if (/skis/.test(l)) return ICON.down;
  return ICON.dot;
}

export function emoteIcon(label: string): string {
  const i = EMOTE_NAMES.get(label);
  if (i !== undefined) return EMOTE_ICON[i] ?? ICON.smile;
  if (/pee|zip/i.test(label)) return EXTRA_ICON.drop;
  if (/conga/i.test(label)) return EXTRA_ICON.conga;
  return ICON.smile;
}

/** A short ring label (the whole one shows in the hub while highlighted). */
export function ringLabel(label: string): string {
  return label
    .replace(/^Put the (.+) down$/, "Drop $1")
    .replace(/^(Throw|Sling|Draw|Swap to) the /, "$1 ")
    .replace(/^Light a firecracker$/, "Firecracker")
    .replace(/^Lost wallet: .*$/, "Lost wallet")
    .replace(/^Stolen skis in the snow$/, "Ditch stolen skis")
    .replace(/^Lower the binoculars$/, "Lower binoculars")
    .replace(/^(Start|Stop|Leave) the conga$/, "$1 conga")
    .replace(/^Start a conga$/, "Start conga");
}

export const WHEEL_CSS = `
.rwheel.one{--hub:44%;touch-action:none}
.rwheel.one .ring,.rwheel.one .hl{-webkit-mask:radial-gradient(closest-side,transparent 0 calc(var(--hub) - .4%),#000 var(--hub) 99.3%,transparent 99.8%);mask:radial-gradient(closest-side,transparent 0 calc(var(--hub) - .4%),#000 var(--hub) 99.3%,transparent 99.8%)}
html.wheel-open .ui .hud-prompt,html.wheel-open .ui .toasts{visibility:hidden}
.rwheel.one .slot{width:var(--sw,90px);margin:0 0 0 calc(var(--sw,90px) / -2);transform:translateY(-50%)}
.rwheel.one .slot .ic{display:block;width:24px;height:24px;margin:0 auto;padding:3px;border-radius:50%;box-sizing:content-box}
.rwheel.one .slot .ic svg{display:block;width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.rwheel.one .slot.held .ic{background:var(--sign);color:var(--ink)}
.rwheel.one .slot.sel.held .ic{background:var(--ink);color:var(--sign)}
.rwheel.one .slot .lb{font:700 13px/1.05 var(--f-display);letter-spacing:.03em;padding-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rwheel.one .slot .sb{display:none}
.rwheel.one .slot .n{margin-bottom:2px}
.rwheel.one .slot.off{opacity:.34}
.rwheel.one .stick{display:none}
.rwheel.one .mid{pointer-events:none}
.rwheel.one .mid .t{display:none}
.rwheel.one .mid .c{font:700 20px/1.05 var(--f-display);max-height:3.2em;overflow:hidden;margin-top:0}
.rwheel.one .mid .s{color:var(--muted)}
html.touch .rwheel.one .slot .n{display:none}
html.touch .rwheel.one .slot .lb{font-size:12px}
html.touch .rwheel.one .slot .ic{width:22px;height:22px}
`;

/** The shared styles, once per page. */
export function wheelCss(): void {
  if (document.getElementById("wheelparts-css")) return;
  const st = document.createElement("style");
  st.id = "wheelparts-css";
  st.textContent = WHEEL_CSS;
  document.head.append(st);
}

/** Size a wheel for the screen: a circle on a desktop; on a phone a wide ellipse clear of the ×, the money plate and the notch. */
export function wheelGeometry(hub: number, desktopMax: number): WheelGeometry {
  const vw = innerWidth,
    vh = innerHeight;
  if (document.documentElement.classList.contains("touch")) {
    const ins = safeInsets();
    const side = Math.max(ins.l, ins.r) + TOUCH_SIDE;
    const h = vh - ins.t - ins.b - TOUCH_TOP * 2;
    const cy = ins.t + TOUCH_TOP + h / 2;
    let w = vw - side * 2;
    // narrow it until the × (top left) and the money plate (top right) sit outside the ellipse
    const keep = [{ x: ins.l + X_BTN, y: ins.t + X_BTN }, corner(".hud-tr")];
    for (let k = 0; k < 40 && keep.some((q) => q && inside(q.x, q.y, vw / 2, cy, w / 2 + TOUCH_CLEAR, h / 2 + TOUCH_CLEAR)); k++) w *= 0.97;
    return { w, h, hubW: w * hub, hubH: h * hub, rx: (w * (1 + hub)) / 4, ry: (h * (1 + hub)) / 4, top: cy };
  }
  const d = Math.max(DESKTOP_MIN, Math.min(desktopMax, vh - DESKTOP_ROOM));
  return { w: d, h: d, hubW: d * hub, hubH: d * hub, rx: (d * (1 + hub)) / 4, ry: (d * (1 + hub)) / 4 };
}

/** Apply a geometry to a wheel of n slots (the hub mask, the slot width). */
export function placeWheel(w: RadialWheel, g: WheelGeometry, hub: number, n: number): void {
  const el = w.element;
  el.style.setProperty("--hub", `${(hub * 100).toFixed(1)}%`);
  el.style.setProperty("--sw", `${Math.round(slotWidth(g, n || 1))}px`);
  w.setGeometry(g);
}

function slotWidth(g: WheelGeometry, n: number): number {
  // Ramanujan's perimeter of the ellipse the slots sit on
  const a = g.rx,
    b = g.ry;
  const per = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  return Math.max(SLOT_MIN, Math.min(SLOT_MAX, (per / n) * 0.94));
}

function inside(x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
}

/** The lower left corner of a visible element, or null. */
function corner(sel: string): { x: number; y: number } | null {
  const e = document.querySelector<HTMLElement>(sel);
  const r = e?.getBoundingClientRect();
  if (!r || !r.width) return null;
  return { x: r.left, y: r.bottom };
}

/** The safe-area insets (the notch), px. */
function safeInsets(): { l: number; r: number; t: number; b: number } {
  const p = document.createElement("div");
  p.style.cssText =
    "position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.append(p);
  const c = getComputedStyle(p);
  const out = { l: parseFloat(c.paddingLeft) || 0, r: parseFloat(c.paddingRight) || 0, t: parseFloat(c.paddingTop) || 0, b: parseFloat(c.paddingBottom) || 0 };
  p.remove();
  return out;
}
