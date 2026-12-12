/**
 * Reusable radial selection wheel (emotes, equipment, conversations and counters), drawn over the game.
 *
 * The pointer is locked while playing, so selection works from raw mouse deltas (move()), not the cursor:
 * the deltas push a virtual stick around the centre and the slot under the stick's angle lights up.
 * Also: arrows / WASD step round the ring one slot at a time (stepKey), digits 1..n (key → "commit"), or a click on
 * a slot when the pointer is free. A wheel built with `hover` (the choice wheel) follows a free cursor or a finger
 * instead: the whole sector under it lights up, and a press and release on the same sector chooses it.
 *
 *   const w = new RadialWheel(hud.root, "Emotes", "Y");
 *   w.open(slots);  w.move(dx, dy);  const i = w.close();   // -1 = nothing chosen
 *
 * Slots go clockwise from the top. Disabled slots are greyed and can't be chosen. The ring is a circle by default;
 * setGeometry() makes it an ellipse (a wide, low ring on a landscape phone), with the slots spaced evenly around it.
 */

import { stripEmoji } from "./theme";
import { arcEdges, slotAtEdges } from "./wheelArc";
import { keyIndex, slotKey, stepDir, stepSlot } from "./wheelKeys";

export interface WheelSlot {
  icon: string;
  label: string;
  sub?: string;
  full?: string;
  disabled?: boolean;
  /** the key cap shown on it, in place of the one its position gives ("" = none) */
  key?: string;
  held?: boolean;
  stack?: { at: number; of: number };
  alt?: { key: string; text: string };
}

export interface WheelGeometry {
  w: number;
  h: number;
  hubW: number;
  hubH: number;
  rx: number;
  ry: number;
  top?: number;
}

export interface WheelOptions {
  cls?: string;
  hover?: boolean;
  /** the highlight never spans more than this many degrees (centred on the slot) */
  maxArcDeg?: number;
  evenArc?: boolean;
  noStick?: boolean;
  keepKeyed?: boolean;
}

const CSS = `
.rwheel{position:fixed;left:50%;top:50%;width:400px;height:400px;margin:-200px 0 0 -200px;z-index:60;pointer-events:none;
  opacity:0;transform:scale(.92);transition:opacity .09s,transform .09s;font-family:var(--f-body);user-select:none;-webkit-user-select:none}
.rwheel.show{opacity:1;transform:scale(1);pointer-events:auto}
.rwheel .ring,.rwheel .hl{position:absolute;inset:0;border-radius:50%;
  -webkit-mask:radial-gradient(circle,transparent 0 28%,#000 28.3% 69%,transparent 69.3%);mask:radial-gradient(circle,transparent 0 28%,#000 28.3% 69%,transparent 69.3%)}
.rwheel .ring{background:rgba(10,17,38,.56)}
.rwheel .hub{position:absolute;left:50%;top:50%;width:218px;height:218px;margin:-109px 0 0 -109px;border-radius:50%;background:radial-gradient(circle,rgba(10,17,38,.22) 0 62%,transparent 71%)}
.rwheel .hl{opacity:0;transition:opacity .06s}
.rwheel .slot{text-shadow:0 1px 2px rgba(5,9,22,.85);position:absolute;width:100px;margin-left:-50px;margin-top:-22px;text-align:center;color:var(--paper);cursor:pointer}
.rwheel .slot .ic{font-size:22px;line-height:26px;display:block}
.rwheel .slot .lb{font:700 17px/1 var(--f-display);display:block;padding-top:2px}
.rwheel .slot .sb{font-size:10.5px;color:var(--muted);display:block;line-height:1.2;margin-top:2px}
.rwheel .slot .n{display:inline-block;margin-bottom:3px;min-width:16px;padding:2px 3px 0;box-sizing:border-box;background:var(--paper);color:var(--ink);border-radius:2px;font:700 12px/13px var(--f-display)}
.rwheel .slot.sel,.rwheel .slot.sel .sb{color:var(--ink);text-shadow:none}
.rwheel .slot.sel .n{background:var(--ink);color:var(--sign)}
.rwheel .slot.off{opacity:.3}
.rwheel .mid{text-shadow:0 1px 3px rgba(5,9,22,.9);position:absolute;left:50%;top:50%;width:150px;margin-left:-75px;transform:translateY(-50%);text-align:center;color:var(--paper)}
.rwheel .mid .t{font:600 12px/1 var(--f-display);color:var(--paper)}
.rwheel .mid .c{font:700 22px/1 var(--f-display);margin-top:5px;min-height:22px;color:var(--sign)}
.rwheel .mid .s{font:600 13px/1.2 var(--f-body);color:var(--paper);margin-top:4px}
.rwheel .mid .w{font:600 11px/1.2 var(--f-body);color:var(--muted);margin-top:4px}
.rwheel .mid .k{display:inline-block;min-width:14px;padding:1px 3px 0;margin-right:4px;background:var(--paper);color:var(--ink);border-radius:2px;font:700 11px/12px var(--f-body)}
.rwheel .mid .h{font-size:10px;line-height:1.2;color:var(--muted);margin-top:5px}
.rwheel .stick{position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px 0 0 -4px;background:var(--sign);box-shadow:0 0 0 1px var(--ink)}
`;

const DEFAULT_GEOMETRY: WheelGeometry = { w: 400, h: 400, hubW: 218, hubH: 218, rx: 136, ry: 136 };
const STICK = 110;
/** keepKeyed: how far the cursor must move, px, before it takes over a highlight made with the keys */
const KEY_KEEP_PX = 6;
const DEAD = 24;
const SPOKE_DEG = 0.4;
export const AT_HUB = -2;
export const AT_OUTSIDE = -3;

const NO_HOVER = matchMedia("(hover: none)");

export class RadialWheel {
  isOpen = false;
  private el: HTMLDivElement;
  private hl: HTMLDivElement;
  private stick: HTMLDivElement;
  private mid: HTMLDivElement;
  private slotsEl: HTMLDivElement;
  private ringEl: HTMLDivElement;
  private hubEl: HTMLDivElement;
  private slots: WheelSlot[] = [];
  private sel = -1;
  private vx = 0;
  private vy = 0;
  private g: WheelGeometry = DEFAULT_GEOMETRY;
  private pressed = AT_OUTSIDE;
  private off: boolean[] = [];
  private keyed = false;
  private edges: number[] | null = null;
  private mx = Number.NaN;
  private my = Number.NaN;
  private kx = Number.NaN;
  private ky = Number.NaN;
  onClick: ((i: number) => void) | null = null;
  onCentre: (() => void) | null = null;
  idle = "…";
  foot = "";

  constructor(
    parent: HTMLElement,
    private title: string,
    private hint: string,
    private opts: WheelOptions = {},
  ) {
    if (!document.getElementById("rwheel-css")) {
      const st = document.createElement("style");
      st.id = "rwheel-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.el = document.createElement("div");
    this.el.className = opts.cls ? `rwheel ${opts.cls}` : "rwheel";
    this.el.innerHTML = `<div class="ring"></div><div class="hub"></div><div class="hl"></div><div class="slots"></div><div class="mid"></div><div class="stick"></div>`;
    this.hl = this.el.querySelector(".hl")!;
    this.slotsEl = this.el.querySelector(".slots")!;
    this.mid = this.el.querySelector(".mid")!;
    this.stick = this.el.querySelector(".stick")!;
    this.ringEl = this.el.querySelector(".ring")!;
    this.hubEl = this.el.querySelector(".hub")!;
    if (opts.hover) this.listenPointer();
    else
      this.el.addEventListener("mousedown", (e) => {
        const s = (e.target as HTMLElement).closest<HTMLElement>(".slot");
        if (!s && this.onCentre && (e.target as HTMLElement).closest(".hub,.mid")) {
          e.preventDefault();
          e.stopPropagation();
          return this.onCentre();
        }
        if (!s) return;
        e.preventDefault();
        e.stopPropagation();
        const i = Number(s.dataset.i);
        if (!this.slots[i]?.disabled) {
          this.select(i);
          this.onClick?.(i);
        }
      });
    parent.append(this.el);
  }

  get element(): HTMLDivElement {
    return this.el;
  }

  open(slots: WheelSlot[]): void {
    this.isOpen = true;
    this.sel = -1;
    this.vx = this.vy = 0;
    this.pressed = AT_OUTSIDE;
    this.setSlots(slots);
    this.el.classList.add("show");
  }

  setGeometry(g: WheelGeometry): void {
    this.g = g;
    const st = this.el.style;
    st.width = `${g.w}px`;
    st.height = `${g.h}px`;
    st.margin = `${-g.h / 2}px 0 0 ${-g.w / 2}px`;
    st.top = g.top === undefined ? "" : `${g.top}px`;
    const hub = this.hubEl.style;
    hub.width = `${g.hubW}px`;
    hub.height = `${g.hubH}px`;
    hub.margin = `${-g.hubH / 2}px 0 0 ${-g.hubW / 2}px`;
    const mid = this.mid.style;
    mid.width = `${Math.round(g.hubW * 0.74)}px`;
    mid.marginLeft = `${-Math.round(g.hubW * 0.37)}px`;
    if (this.slots.length) this.setSlots(this.slots);
  }

  setSlots(slots: WheelSlot[]): void {
    this.slots = slots;
    const n = slots.length;
    const g = this.g;
    this.edges = this.opts.evenArc && n ? arcEdges(n, g.rx, g.ry) : null;
    this.ringEl.style.background = `${this.spokes(n)}, rgba(10,17,38,.56)`;
    this.off.length = n;
    for (let i = 0; i < n; i++) this.off[i] = !!slots[i].disabled;
    this.slotsEl.innerHTML = slots
      .map((s, i) => {
        const a = this.centreAngle(i, n);
        const x = g.w / 2 + Math.sin(a) * g.rx,
          y = g.h / 2 - Math.cos(a) * g.ry;
        const key = s.key ?? slotKey(i);
        return `<div class="slot${s.disabled ? " off" : ""}${s.held ? " held" : ""}" data-i="${i}" style="left:${x}px;top:${y}px">${key ? `<span class="n">${key}</span>` : ""}${stripEmoji(s.icon) ? `<span class="ic">${s.icon}</span>` : ""}<span class="lb">${esc(s.label)}</span>${s.sub ? `<span class="sb">${esc(s.sub)}</span>` : ""}${s.stack ? `<span class="mk"><b class="cy" data-d="-1">‹</b>${s.stack.at}/${s.stack.of}<b class="cy" data-d="1">›</b></span>` : ""}</div>`;
      })
      .join("");
    if (this.sel >= 0 && (this.sel >= n || slots[this.sel]?.disabled)) this.sel = -1;
    this.paint();
  }

  move(dx: number, dy: number): void {
    if (!this.isOpen || (dx === 0 && dy === 0)) return;
    this.vx += dx;
    this.vy += dy;
    const l = Math.hypot(this.vx, this.vy);
    if (l > STICK) {
      this.vx *= STICK / l;
      this.vy *= STICK / l;
    }
    this.pickFromStick();
  }

  stepKey(code: string): boolean {
    const d = stepDir(code);
    if (!d) return false;
    const i = stepSlot(this.off, this.sel, d);
    if (i >= 0) {
      this.select(i);
      this.keyed = true;
      this.kx = this.mx;
      this.ky = this.my;
    }
    return true;
  }

  get keyHighlighted(): boolean {
    return this.keyed && this.sel >= 0;
  }

  digit(code: string): number {
    const i = keyIndex(code);
    if (i < 0 || i >= this.slots.length || this.slots[i].disabled) return -1;
    this.select(i);
    return i;
  }

  highlight(i: number, byKey = false): void {
    if (i >= 0 && (i >= this.slots.length || this.slots[i].disabled)) return;
    if (i < 0) {
      this.sel = -1;
      this.vx = this.vy = 0;
      this.paint();
    } else {
      this.select(i);
      this.keyed = byKey;
      if (byKey) {
        this.kx = this.mx;
        this.ky = this.my;
      }
    }
  }

  edgeAngleDeg(k: number): number {
    return this.edgeDeg(k, this.slots.length || 1);
  }

  /** Parametric angle (radians, 0 = up, clockwise) of the middle of slot i of n. */
  centreAngle(i: number, n: number): number {
    const e = this.edges;
    return e ? (e[i] + e[i + 1]) / 2 : (i / n) * Math.PI * 2;
  }

  retitle(title: string, hint: string, idle = "…"): void {
    this.title = title;
    this.hint = hint;
    this.idle = idle;
    this.sel = -1;
    this.vx = this.vy = 0;
    this.paint();
  }

  get selected(): number {
    return this.sel;
  }

  close(): number {
    const i = this.sel;
    this.isOpen = false;
    this.el.classList.remove("show");
    this.pressed = AT_OUTSIDE;
    return i >= 0 && !this.slots[i]?.disabled ? i : -1;
  }

  pointAt(clientX: number, clientY: number): number {
    const r = this.el.getBoundingClientRect();
    const g = this.g;
    if (!r.width || !this.slots.length) return AT_OUTSIDE;
    const dx = ((clientX - r.left) / r.width - 0.5) * g.w,
      dy = ((clientY - r.top) / r.height - 0.5) * g.h;
    if ((dx / (g.hubW / 2)) ** 2 + (dy / (g.hubH / 2)) ** 2 <= 1) return AT_HUB;
    if ((dx / (g.w / 2)) ** 2 + (dy / (g.h / 2)) ** 2 > 1) return AT_OUTSIDE;
    return this.slotAtAngle(Math.atan2(dx / g.rx, -dy / g.ry));
  }

  private listenPointer(): void {
    const el = this.el;
    el.addEventListener("pointermove", (e) => {
      if (!this.isOpen) return;
      if (e.pointerType !== "mouse" && this.pressed === AT_OUTSIDE) return;
      // the browser repeats the last mouse position when the slots are redrawn: that is no hover, and must not
      if (e.pointerType === "mouse" && ((e.clientX === this.mx && e.clientY === this.my) || NO_HOVER.matches)) return;
      if (e.pointerType === "mouse") {
        this.mx = e.clientX;
        this.my = e.clientY;
      }
      const i = this.pointAt(e.clientX, e.clientY);
      if (this.opts.keepKeyed && this.keyed && this.sel >= 0 && e.pointerType === "mouse") {
        if (Math.hypot(e.clientX - this.kx, e.clientY - this.ky) < KEY_KEEP_PX || i < 0) return;
      }
      this.highlight(i >= 0 ? i : -1);
    });
    el.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse" && this.isOpen && !(this.opts.keepKeyed && this.keyed)) this.highlight(-1);
    });
    el.addEventListener("pointerdown", (e) => {
      if (!this.isOpen) return;
      const i = this.pointAt(e.clientX, e.clientY);
      if (i === AT_OUTSIDE) return;
      e.preventDefault();
      e.stopPropagation();
      this.pressed = i;
      if (i >= 0) this.highlight(i);
    });
    el.addEventListener("pointerup", (e) => {
      if (!this.isOpen) return;
      const i = this.pointAt(e.clientX, e.clientY);
      const was = this.pressed;
      this.pressed = AT_OUTSIDE;
      if (was === AT_OUTSIDE) return;
      e.preventDefault();
      e.stopPropagation();
      if (i === AT_HUB && was === AT_HUB) this.onCentre?.();
      else if (i >= 0 && !this.slots[i].disabled) this.onClick?.(i);
    });
    // the press and release are handled above; the click that follows must not reach the game behind
    el.addEventListener("click", (e) => e.stopPropagation());
    el.addEventListener("mousedown", (e) => e.stopPropagation());
  }

  private select(i: number): void {
    this.keyed = false;
    const n = this.slots.length || 1;
    const a = this.centreAngle(i, n);
    this.vx = Math.sin(a) * STICK;
    this.vy = -Math.cos(a) * STICK;
    this.sel = i;
    this.paint();
  }

  private slotAtAngle(a: number): number {
    const n = this.slots.length;
    const i = this.edges ? slotAtEdges(this.edges, a) : ((Math.round(a / ((Math.PI * 2) / n)) % n) + n) % n;
    return this.slots[i]?.disabled ? -1 : i;
  }

  private pickFromStick(): void {
    if (!this.slots.length) return;
    const was = this.sel;
    if (Math.hypot(this.vx, this.vy) < DEAD) this.sel = -1;
    else this.sel = this.slotAtAngle(Math.atan2(this.vx / this.g.rx, -this.vy / this.g.ry));
    if (this.sel !== was) this.keyed = false;
    else if (this.opts.noStick) return;
    this.paint();
  }

  private edgeDeg(k: number, n: number): number {
    const a = this.edges ? this.edges[k] : ((k - 0.5) / n) * Math.PI * 2;
    return (Math.atan2(Math.sin(a) * this.g.rx, Math.cos(a) * this.g.ry) * 180) / Math.PI;
  }

  private spokes(n: number): string {
    const line = "rgba(255,255,255,.13)";
    if (this.g.rx === this.g.ry && !this.edges) {
      const w = 360 / (n || 1);
      return `repeating-conic-gradient(from ${-w / 2}deg, ${line} 0deg ${SPOKE_DEG}deg, transparent ${SPOKE_DEG}deg ${w}deg)`;
    }
    const from = this.edgeDeg(0, n);
    const stops: string[] = [];
    for (let k = 0; k < n; k++) {
      const d = (((this.edgeDeg(k, n) - from) % 360) + 360) % 360;
      stops.push(`${line} ${d}deg ${d + SPOKE_DEG}deg`, `transparent ${d + SPOKE_DEG}deg`);
    }
    return `conic-gradient(from ${from}deg, ${stops.join(", ")} 360deg)`;
  }

  private paint(): void {
    const n = this.slots.length || 1;
    const els = this.slotsEl.children;
    for (let i = 0; i < els.length; i++) els[i].classList.toggle("sel", i === this.sel);
    if (this.sel >= 0) {
      let from = this.edgeDeg(this.sel, n);
      let w = (((this.edgeDeg(this.sel + 1, n) - from) % 360) + 360) % 360 || 360;
      const max = this.opts.maxArcDeg ?? 360;
      if (w > max) {
        from += (w - max) / 2;
        w = max;
      }
      this.hl.style.background = `conic-gradient(from ${from}deg, rgba(233,240,244,.9) 0deg ${w}deg, transparent ${w}deg)`;
      this.hl.style.opacity = "1";
    } else this.hl.style.opacity = "0";
    this.stick.style.transform = `translate(${this.vx * 0.55}px, ${this.vy * 0.55}px)`;
    const s = this.sel >= 0 ? this.slots[this.sel] : null;
    const big = s ? (s.full ?? s.label) : this.idle;
    const sub = s && this.opts.hover && s.sub ? `<div class="s">${esc(s.sub)}</div>` : "";
    const alt = s?.alt ? `<div class="w"><span class="k">${esc(s.alt.key)}</span>${esc(s.alt.text)}</div>` : "";
    const foot = this.foot ? `<div class="w">${esc(this.foot)}</div>` : "";
    this.mid.innerHTML = `<div class="t">${esc(this.title)}</div><div class="c">${esc(big)}</div>${sub}${alt}${foot}<div class="h">${esc(this.hint)}</div>`;
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
