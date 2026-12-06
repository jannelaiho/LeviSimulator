/**
 * Reusable radial selection wheel (emotes, equipment…), drawn in the centre of the screen.
 *
 * The pointer is locked while playing, so selection works from raw mouse deltas (move()), not the cursor:
 * the deltas push a virtual stick around the centre and the slot under the stick's angle lights up.
 * Also: WASD / arrows (dirKey), digits 1..n (key → "commit"), or a click on a slot when the pointer is free.
 *
 *   const w = new RadialWheel(hud.root, "Emotes", "Y");
 *   w.open(slots);  w.move(dx, dy);  const i = w.close();   // -1 = nothing chosen
 *
 * Slots go clockwise from the top. Disabled slots are greyed and can't be chosen.
 */

import { stripEmoji } from "./theme";
import { keyIndex, slotKey } from "./wheelKeys"; // (wheelkeys)

export interface WheelSlot {
  /** emoji / short symbol */
  icon: string;
  label: string;
  /** small second line (e.g. "2/4 sips", "rent at a booth") */
  sub?: string;
  disabled?: boolean;
}

const CSS = `
.rwheel{position:fixed;left:50%;top:50%;width:400px;height:400px;margin:-200px 0 0 -200px;z-index:60;pointer-events:none;
  opacity:0;transform:scale(.92);transition:opacity .09s,transform .09s;font-family:var(--f-body);user-select:none}
.rwheel.show{opacity:1;transform:scale(1);pointer-events:auto}
.rwheel .ring,.rwheel .hl{position:absolute;inset:0;border-radius:50%;
  -webkit-mask:radial-gradient(circle,transparent 0 28%,#000 28.3% 69%,transparent 69.3%);mask:radial-gradient(circle,transparent 0 28%,#000 28.3% 69%,transparent 69.3%)}
.rwheel .ring{background:var(--plate)}
.rwheel .hub{position:absolute;left:50%;top:50%;width:218px;height:218px;margin:-109px 0 0 -109px;border-radius:50%;background:var(--plate)}
.rwheel .hl{opacity:0;transition:opacity .06s}
.rwheel .slot{position:absolute;width:100px;margin-left:-50px;margin-top:-22px;text-align:center;color:var(--paper);cursor:pointer}
.rwheel .slot .ic{font-size:22px;line-height:26px;display:block}
.rwheel .slot .lb{font:700 17px/1 var(--f-display);letter-spacing:.04em;text-transform:uppercase;display:block;padding-top:2px}
.rwheel .slot .sb{font-size:10.5px;color:var(--muted);display:block;line-height:1.2;margin-top:2px}
.rwheel .slot .n{display:inline-block;margin-bottom:3px;min-width:16px;padding:2px 3px 0;box-sizing:border-box;background:var(--paper);color:var(--ink);border-radius:2px;font:700 12px/13px var(--f-display)}
.rwheel .slot.sel,.rwheel .slot.sel .sb{color:var(--ink)}
.rwheel .slot.sel .n{background:var(--ink);color:var(--sign)}
.rwheel .slot.off{opacity:.3}
.rwheel .mid{position:absolute;left:50%;top:50%;width:150px;margin-left:-75px;transform:translateY(-50%);text-align:center;color:var(--paper)}
.rwheel .mid .t{font:600 12px/1 var(--f-display);letter-spacing:.12em;text-transform:uppercase;color:var(--paper)}
.rwheel .mid .c{font:700 22px/1 var(--f-display);text-transform:uppercase;margin-top:5px;min-height:22px;color:var(--sign)}
.rwheel .mid .h{font-size:10px;line-height:1.2;color:var(--muted);margin-top:5px}
.rwheel .stick{position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px 0 0 -4px;background:var(--sign);box-shadow:0 0 0 1px var(--ink)}
`;

const RADIUS = 136;
const STICK = 110;
const DEAD = 24;
const DIRS: Record<string, [number, number]> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export class RadialWheel {
  isOpen = false;
  private el: HTMLDivElement;
  private hl: HTMLDivElement;
  private stick: HTMLDivElement;
  private mid: HTMLDivElement;
  private slotsEl: HTMLDivElement;
  private slots: WheelSlot[] = [];
  private sel = -1;
  private vx = 0;
  private vy = 0;
  private dirs = new Set<string>();
  /** a slot was clicked with a free pointer */
  onClick: ((i: number) => void) | null = null;
  /** (wheelkeys) the hub was clicked with a free pointer (grouped wheels: back) */
  onCentre: (() => void) | null = null;
  /** (wheelkeys) the hub's big line while nothing is highlighted */
  idle = "…";

  constructor(
    parent: HTMLElement,
    private title: string,
    private hint: string,
  ) {
    if (!document.getElementById("rwheel-css")) {
      const st = document.createElement("style");
      st.id = "rwheel-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.el = document.createElement("div");
    this.el.className = "rwheel";
    this.el.innerHTML = `<div class="ring"></div><div class="hub"></div><div class="hl"></div><div class="slots"></div><div class="mid"></div><div class="stick"></div>`;
    this.hl = this.el.querySelector(".hl")!;
    this.slotsEl = this.el.querySelector(".slots")!;
    this.mid = this.el.querySelector(".mid")!;
    this.stick = this.el.querySelector(".stick")!;
    this.el.addEventListener("mousedown", (e) => {
      const s = (e.target as HTMLElement).closest<HTMLElement>(".slot");
      if (!s && this.onCentre && (e.target as HTMLElement).closest(".hub,.mid")) {
        // (wheelkeys)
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

  open(slots: WheelSlot[]): void {
    this.isOpen = true;
    this.sel = -1;
    this.vx = this.vy = 0;
    this.dirs.clear();
    this.setSlots(slots);
    this.el.classList.add("show");
  }

  /** Refresh the slots (labels / availability) while open. */
  setSlots(slots: WheelSlot[]): void {
    this.slots = slots;
    const n = slots.length;
    // hairline spokes between the sectors
    const w = 360 / (n || 1);
    (this.el.querySelector(".ring") as HTMLElement).style.background =
      `repeating-conic-gradient(from ${-w / 2}deg, rgba(244,241,232,.2) 0deg .7deg, transparent .7deg ${w}deg), var(--plate)`;
    this.slotsEl.innerHTML = slots
      .map((s, i) => {
        const a = (i / n) * Math.PI * 2;
        const x = 200 + Math.sin(a) * RADIUS,
          y = 200 - Math.cos(a) * RADIUS;
        return `<div class="slot${s.disabled ? " off" : ""}" data-i="${i}" style="left:${x}px;top:${y}px">${slotKey(i) ? `<span class="n">${slotKey(i)}</span>` : ""}${stripEmoji(s.icon) ? `<span class="ic">${s.icon}</span>` : ""}<span class="lb">${esc(s.label)}</span>${s.sub ? `<span class="sb">${esc(s.sub)}</span>` : ""}</div>`;
      })
      .join("");
    if (this.sel >= 0 && slots[this.sel]?.disabled) this.sel = -1;
    this.paint();
  }

  /** Raw mouse movement (pointer lock deltas). */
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

  /** WASD / arrows held: point the stick that way. Returns true if the code is a direction key. */
  dirKey(code: string, down: boolean): boolean {
    if (!DIRS[code]) return false;
    if (down) this.dirs.add(code);
    else this.dirs.delete(code);
    if (!down) return true;
    let x = 0,
      y = 0;
    for (const c of this.dirs) {
      x += DIRS[c][0];
      y += DIRS[c][1];
    }
    if (x || y) {
      const l = Math.hypot(x, y);
      this.vx = (x / l) * STICK;
      this.vy = (y / l) * STICK;
      this.pickFromStick();
    }
    return true;
  }

  /** Digit keys: select slot n (1–9, 0 = the 10th; src/ui/wheelKeys.ts). Returns the index (or -1). */
  digit(code: string): number {
    const i = keyIndex(code); // (wheelkeys) was 1–9 only: a 10th slot showed "10" and no key reached it
    if (i < 0 || i >= this.slots.length || this.slots[i].disabled) return -1;
    this.select(i);
    return i;
  }

  /** (wheelkeys) a grouped wheel moves between rings: new title / hint, nothing highlighted, the stick centred */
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

  /** Close; returns the chosen slot (-1 = none). */
  close(): number {
    const i = this.sel;
    this.isOpen = false;
    this.el.classList.remove("show");
    this.dirs.clear();
    return i >= 0 && !this.slots[i]?.disabled ? i : -1;
  }

  private select(i: number): void {
    const n = this.slots.length || 1;
    const a = (i / n) * Math.PI * 2;
    this.vx = Math.sin(a) * STICK;
    this.vy = -Math.cos(a) * STICK;
    this.sel = i;
    this.paint();
  }

  private pickFromStick(): void {
    const n = this.slots.length;
    if (!n) return;
    if (Math.hypot(this.vx, this.vy) < DEAD) {
      this.sel = -1;
    } else {
      const a = Math.atan2(this.vx, -this.vy); // 0 = up, clockwise
      const i = ((Math.round(a / ((Math.PI * 2) / n)) % n) + n) % n;
      this.sel = this.slots[i].disabled ? -1 : i;
    }
    this.paint();
  }

  private paint(): void {
    const n = this.slots.length || 1;
    const els = this.slotsEl.children;
    for (let i = 0; i < els.length; i++) els[i].classList.toggle("sel", i === this.sel);
    if (this.sel >= 0) {
      const w = 360 / n;
      const from = this.sel * w - w / 2;
      this.hl.style.background = `conic-gradient(from ${from}deg, var(--sign) 0deg ${w}deg, transparent ${w}deg)`;
      this.hl.style.opacity = "1";
    } else this.hl.style.opacity = "0";
    this.stick.style.transform = `translate(${this.vx * 0.55}px, ${this.vy * 0.55}px)`;
    const s = this.sel >= 0 ? this.slots[this.sel] : null;
    this.mid.innerHTML = `<div class="t">${esc(this.title)}</div><div class="c">${s ? esc(s.label) : esc(this.idle)}</div><div class="h">${esc(this.hint)}</div>`;
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
