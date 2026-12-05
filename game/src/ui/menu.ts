/** Venue / ticket booth menu overlay. */
import type { MenuEntry } from "../sim/items";
import { escapeHtml } from "./hud";
import { stripEmoji } from "./theme";
import { keyIndex, MENU_LETTERS, slotKey } from "./wheelKeys"; // (wheelkeys)

export class VenueMenu {
  private overlay: HTMLDivElement;
  private title: HTMLHeadingElement;
  private sub: HTMLDivElement;
  private line: HTMLDivElement;
  private list: HTMLDivElement;
  private money: HTMLSpanElement;
  private entries: MenuEntry[] = [];
  private onPick: (e: MenuEntry) => void = () => {};
  /** (sweepfix) keyboard highlight: -1 = none yet (E leaves); set by arrows / W-S, then Enter or E picks */
  private sel = -1;
  private selTitle = "";
  isOpen = false;

  constructor(parent: HTMLElement) {
    this.overlay = document.createElement("div");
    this.overlay.className = "overlay venue-menu"; // (touch2) venue-menu: touch screens show it as a right-hand sheet (src/ui/touch.ts)
    this.overlay.innerHTML = `<div class="card"><h2></h2><div class="sub"></div><div class="line"></div><div class="menu-list"></div>
      <div class="menu-foot"><span class="keys">1–9 or click to choose · E / Esc to leave</span><span class="m"></span></div></div>`;
    parent.append(this.overlay);
    this.title = this.overlay.querySelector("h2")!;
    this.sub = this.overlay.querySelector(".sub")!;
    this.line = this.overlay.querySelector(".line")!;
    this.list = this.overlay.querySelector(".menu-list")!;
    this.money = this.overlay.querySelector(".m")!;
  }

  open(title: string, sub: string, entries: MenuEntry[], onPick: (e: MenuEntry) => void): void {
    this.entries = entries;
    this.onPick = onPick;
    // (sweepfix) keep the highlight when the same menu re-opens after a purchase
    if (!this.isOpen || title !== this.selTitle) this.sel = -1;
    this.selTitle = title;
    if (this.sel >= entries.length) this.sel = entries.length - 1;
    this.title.textContent = stripEmoji(title);
    this.sub.textContent = stripEmoji(sub);
    this.list.innerHTML = "";
    entries.forEach((e, i) => {
      const b = document.createElement("button");
      b.className = "menu-item";
      if (e.kind === "action") b.classList.add("act"); // (touch2) touch: jobs / specials below the drinks
      b.innerHTML = `<span>${slotKey(i, MENU_LETTERS) ? `<span class="k">${slotKey(i, MENU_LETTERS)}</span>` : ""}${escapeHtml(stripEmoji(e.label))}</span><span class="price">${e.price != null ? `€${e.price}` : ""}</span>`;
      b.onclick = () => this.onPick(e);
      this.list.append(b);
    });
    // (sweepfix) more than 9 entries: arrows reach the rest
    const foot = this.overlay.querySelector(".menu-foot .keys");
    if (foot) foot.textContent = entries.length > 9 ? "1–9 · 0 · ↑↓ / W S + Enter · click · Esc to leave" : "1–9 or click to choose · E / Esc to leave"; // (wheelkeys) 0 = the 10th, then letters
    this.paintSel();
    this.overlay.classList.add("show");
    this.isOpen = true;
  }

  close(): void {
    this.overlay.classList.remove("show");
    this.isOpen = false;
  }

  /** (sweepfix) E with a keyboard highlight picks it; without one E leaves (old behaviour). */
  get hasSel(): boolean {
    return this.isOpen && this.sel >= 0 && this.sel < this.entries.length;
  }

  private paintSel(): void {
    const items = this.list.children;
    for (let i = 0; i < items.length; i++) items[i].classList.toggle("sel", i === this.sel);
    const el = items[this.sel] as HTMLElement | undefined;
    el?.scrollIntoView?.({ block: "nearest" });
  }

  /** Number key → entry; arrows / W S move the highlight, Enter (or E, see hasSel) picks it. Returns true if handled. */
  key(code: string): boolean {
    const n = this.entries.length;
    if (n && (code === "ArrowDown" || code === "KeyS" || code === "ArrowUp" || code === "KeyW")) {
      const d = code === "ArrowDown" || code === "KeyS" ? 1 : -1;
      this.sel = this.sel < 0 ? (d > 0 ? 0 : n - 1) : (this.sel + d + n) % n; // (sweepfix)
      this.paintSel();
      return true;
    }
    if (code === "Enter" || code === "NumpadEnter" || code === "KeyE") {
      const e = this.hasSel ? this.entries[this.sel] : undefined;
      if (e) this.onPick(e);
      return !!e;
    }
    const i = keyIndex(code, MENU_LETTERS); // (wheelkeys) 1–9, 0 = the 10th, then the letter on the entry
    if (i < 0) return false;
    const e = this.entries[i];
    if (e) this.onPick(e);
    return true;
  }

  setLine(text: string, money: number): void {
    text = stripEmoji(text);
    if (this.line.textContent !== text) this.line.textContent = text;
    const m = `Wallet: €${Math.round(money)}`;
    if (this.money.textContent !== m) this.money.textContent = m;
  }
}
