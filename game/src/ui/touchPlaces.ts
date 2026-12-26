import { PHONE } from "./device";
import { besideContest, type LeftPills, placePills } from "./leftPills";

const CHAT_X = 105;
const CHAT_UP = 217;
const COLUMN_GAP = 6;
const PLATE_ZOOM = 0.66;
function moveTo(el: HTMLElement, x: number | null, y: number | null): void {
  const left = x === null ? "" : `${Math.round(x)}px`;
  const top = y === null ? "" : `${Math.round(y)}px`;
  if (el.style.left !== left) el.style.left = left;
  if (el.style.top !== top) el.style.top = top;
}

/** The right edge of the contest panel, which has the chase plate's usual place at the top; 0 without one. */
function contestRight(ui: HTMLElement): number {
  let right = 0;
  if (ui.classList.contains("racing")) for (const p of ui.querySelectorAll(".ev-race")) right = Math.max(right, p.getBoundingClientRect().right);
  return right;
}

/** Keeps the plates, the Phone button, the Menu row and the chat clear of each other as they grow, move and hide. */
export class TouchPlaces {
  constructor(
    private root: HTMLElement,
    private phone: HTMLElement,
    private menu: HTMLElement,
  ) {}

  update(): void {
    this.placePhone();
    this.placeHeat();
    this.placeLeftPills();
    if (PHONE) this.placeChat();
  }

  private placeHeat(): void {
    const heat = document.querySelector<HTMLElement>(".drv-heat");
    const ui = heat?.parentElement;
    if (!heat || !ui) return;
    const quiet = PHONE && document.documentElement.classList.contains("hud-quiet");
    const map = quiet ? null : document.querySelector<HTMLElement>(".minimap");
    const under = quiet || (PHONE && !!map?.offsetParent);
    const by = map?.offsetParent && PHONE ? map : document.querySelector<HTMLElement>(".hud-tl");
    if (!by) return;
    const r = by.getBoundingClientRect(),
      o = ui.getBoundingClientRect();
    const x = under ? r.left - o.left : r.right - o.left + 8;
    moveTo(heat, x, under ? r.bottom - o.top + COLUMN_GAP : null);
    if (!PHONE) return;
    let y = (heat.offsetWidth ? heat.getBoundingClientRect() : r).bottom - o.top + COLUMN_GAP;
    const wanted = document.querySelector<HTMLElement>(".wanted");
    // a race clock has the place at the top, so the chase plate joins the column beside the map
    const clock = !!document.querySelector(".clock-plate.on:not(.off)");
    if (wanted) {
      const contest = clock ? 0 : contestRight(ui);
      if (contest) {
        const money = ui.querySelector<HTMLElement>(".hud-tr:not(.idle)")?.getBoundingClientRect();
        const at = besideContest(contest, wanted.getBoundingClientRect().width, money?.width ? money : null);
        moveTo(wanted, (at.x - o.left) / PLATE_ZOOM, at.y === null ? null : (at.y - o.top) / PLATE_ZOOM);
      } else moveTo(wanted, clock ? x / PLATE_ZOOM : null, clock ? y / PLATE_ZOOM : null);
      if (clock && wanted.offsetWidth) y = wanted.getBoundingClientRect().bottom - o.top + COLUMN_GAP;
    }
    const police = document.querySelector<HTMLElement>(".drv-police");
    if (police) moveTo(police, x, y);
  }

  private placePhone(): void {
    const tr = document.querySelector<HTMLElement>(".hud-tr");
    const r = tr?.getBoundingClientRect(),
      root = this.root.getBoundingClientRect();
    // never off screen: a money plate that is momentarily wide (a long line in it) leaves the button where it was
    const quiet = PHONE && document.documentElement.classList.contains("hud-quiet");
    const right = !quiet && r && r.width ? Math.round(root.right - r.left + 8) : 12;
    if (right > Math.min(220, root.width * 0.4)) return;
    const v = `${right}px`;
    if (this.phone.style.right !== v) this.phone.style.right = v;
    const mv = `${right + 44}px`;
    if (this.menu.style.right !== mv) this.menu.style.right = mv;
  }

  private tlB = "";
  private tlX = "";
  private placeLeftPills(): void {
    const map = PHONE && document.documentElement.classList.contains("hud-quiet") ? document.querySelector<HTMLElement>(".minimap") : null;
    const under = map?.offsetParent ? map : document.querySelector<HTMLElement>(".hud-tl");
    const r = under?.getBoundingClientRect();
    const root = this.root.getBoundingClientRect();
    if (!r || !r.height) return;
    const warns = map && document.querySelector<HTMLElement>(".ui.racing .hud-tl:has(.hud-warns)")?.getBoundingClientRect();
    const at = placePills(root, r, warns || null);
    this.placeChip(root, at);
    const v = `${at.y}px`;
    const x = `${at.x}px`;
    if (v === this.tlB && x === this.tlX) return;
    this.tlB = v;
    this.tlX = x;
    this.root.style.setProperty("--tl-x", x);
    this.root.style.setProperty("--tl-b", v);
  }

  private placeChip(root: DOMRect, at: LeftPills): void {
    const chip = document.querySelector<HTMLElement>(".vc-chip");
    if (!chip) return;
    moveTo(chip, at.chip && root.left + at.chip.x, at.chip && root.top + at.chip.y);
    chip.classList.toggle("dot", !!at.chip && at.beside);
  }

  private chatAt = "";
  private placeChat(): void {
    const root = this.root.getBoundingClientRect();
    const tl = document.querySelector(".hud-tl")?.getBoundingClientRect();
    let x = CHAT_X,
      y = root.height - CHAT_UP;
    if (tl && tl.width && tl.right > root.left + x) y = Math.max(y, tl.bottom - root.top + 8);
    for (const plate of document.querySelectorAll(".drv-heat, .drv-police")) {
      const r = plate.getBoundingClientRect();
      if (r.width) y = Math.max(y, r.bottom - root.top + COLUMN_GAP);
    }
    for (const pill of this.root.querySelectorAll(".talk")) {
      const r = pill.getBoundingClientRect();
      if (r.width && r.bottom - root.top > y) x = Math.max(x, r.right - root.left + 8);
    }
    const at = `${Math.round(x)},${Math.round(y)}`;
    if (at === this.chatAt) return;
    this.chatAt = at;
    const st = document.documentElement.style;
    st.setProperty("--chat-x", `${Math.round(x)}px`);
    st.setProperty("--chat-y", `${Math.round(y)}px`);
  }
}
