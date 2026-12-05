/** Venue / ticket booth menu overlay. */
import type { MenuEntry } from "../sim/items";
import { escapeHtml } from "./hud";
import { stripEmoji } from "./theme";

export class VenueMenu {
  private overlay: HTMLDivElement;
  private title: HTMLHeadingElement;
  private sub: HTMLDivElement;
  private line: HTMLDivElement;
  private list: HTMLDivElement;
  private money: HTMLSpanElement;
  private entries: MenuEntry[] = [];
  private onPick: (e: MenuEntry) => void = () => {};
  isOpen = false;

  constructor(parent: HTMLElement) {
    this.overlay = document.createElement("div");
    this.overlay.className = "overlay venue-menu"; // (touch2) venue-menu: touch screens show it as a right-hand sheet (src/ui/touch.ts)
    this.overlay.innerHTML = `<div class="card"><h2></h2><div class="sub"></div><div class="line"></div><div class="menu-list"></div>
      <div class="menu-foot"><span>1–9 or click to choose · E / Esc to leave</span><span class="m"></span></div></div>`;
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
    this.title.textContent = stripEmoji(title);
    this.sub.textContent = stripEmoji(sub);
    this.list.innerHTML = "";
    entries.forEach((e, i) => {
      const b = document.createElement("button");
      b.className = "menu-item";
      if (e.kind === "action") b.classList.add("act"); // (touch2) touch: jobs / specials below the drinks
      b.innerHTML = `<span><span class="k">${i + 1}</span>${escapeHtml(stripEmoji(e.label))}</span><span class="price">${e.price != null ? `€${e.price}` : ""}</span>`;
      b.onclick = () => this.onPick(e);
      this.list.append(b);
    });
    this.overlay.classList.add("show");
    this.isOpen = true;
  }

  close(): void {
    this.overlay.classList.remove("show");
    this.isOpen = false;
  }

  /** Number key → entry. Returns true if handled. */
  key(code: string): boolean {
    const m = /^(Digit|Numpad)([1-9])$/.exec(code);
    if (!m) return false;
    const e = this.entries[Number(m[2]) - 1];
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
