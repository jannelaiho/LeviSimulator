import { nextInDirection } from "../gamepad/layout";
import { TOUCH } from "./device";
import { physicalCode, physicalShift } from "./keyBinds";
import { isTextField } from "./typing";

const MAP = ".map2.show";
/** In front first. A panel that takes every key itself (webcams, the pause menu, the camera and its post sheet) is not listed. */
const MODAL = [
  ".loading.failed",
  ".snd-panel.show",
  ".pf-code.show",
  ".pf-creator.show",
  ".overlay.help.show",
  ".gift-screen",
  ".air-invite",
  MAP,
  ".ph.show .vc-call.busy",
  ".ph.show",
];
const TITLE = ".title.show";
const CARD = ".pop-card.show";
const SETTINGS_BUTTON = ".snd-btn";
const STOPS = "a[href],button,input,select,textarea,summary,[tabindex]";

// Safari has checkVisibility only from 17.4. Opacity does not count: a card fades in from nothing after it opens
const seen = (el: Element): boolean =>
  typeof el.checkVisibility === "function"
    ? el.checkVisibility({ visibilityProperty: true })
    : el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible";

let byKey = false;
let reached: EventTarget | null = null;

const radioStop = (el: HTMLElement, all: HTMLElement[]): boolean => {
  if (!(el instanceof HTMLInputElement) || el.type !== "radio" || el.checked) return true;
  const group = all.filter((o): o is HTMLInputElement => o instanceof HTMLInputElement && o.type === "radio" && o.name === el.name);
  return !group.some((o) => o.checked) && group[0] === el;
};

function stopsIn(roots: Element[]): HTMLElement[] {
  const all = roots
    .flatMap((r) => [r as HTMLElement, ...r.querySelectorAll<HTMLElement>(STOPS)])
    .filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && seen(el));
  return all.filter((el) => radioStop(el, all));
}

function rootsInFront(): Element[] {
  for (const s of MODAL) {
    const el = document.querySelector(s);
    if (el && seen(el)) return [el];
  }
  const title = document.querySelector(TITLE);
  if (title && seen(title)) return [title, ...document.querySelectorAll(SETTINGS_BUTTON)];
  // a card lies over the running game, where Tab is the wheel's, until the player has gone into it
  const card = document.activeElement?.closest(CARD);
  return card ? [card] : [];
}

export const nextStop = (at: number, step: 1 | -1, n: number): number => (at < 0 ? (step > 0 ? 0 : n - 1) : (at + step + n) % n);

function moveFocus(e: KeyboardEvent): void {
  const stops = stopsIn(rootsInFront());
  if (!stops.length) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  stops[nextStop(stops.indexOf(document.activeElement as HTMLElement), physicalShift(e) ? -1 : 1, stops.length)].focus();
}

/** Enter and Space belong to a control the player moved to with the keys, not to the chat or a jump. */
export function pressesControl(e: KeyboardEvent): boolean {
  const code = physicalCode(e);
  if (e.defaultPrevented || e.target !== reached || (code !== "Enter" && code !== "NumpadEnter" && code !== "Space")) return false;
  const t = e.target;
  return t instanceof HTMLElement && !isTextField(t) && t.matches(STOPS) && seen(t);
}

/** The panels a controller works in, in front first; empty while the game itself has the controls. */
export function padPanels(askedCard: boolean): Element[] {
  const roots = rootsInFront();
  if (roots.length || !askedCard) return roots;
  const card = document.querySelector(CARD);
  return card && seen(card) ? [card] : [];
}

const focused = (roots: readonly Element[]): HTMLElement | null => {
  const el = document.activeElement;
  if (el instanceof HTMLElement) for (const r of roots) if (r !== el && r.contains(el)) return el;
  return null;
};

/** Moves a slider or a list by one step; anything else gets the arrow key, for the rows that take it. */
function turn(el: HTMLElement, dx: number): boolean {
  if (el instanceof HTMLInputElement && el.type === "range") {
    if (dx > 0) el.stepUp();
    else el.stepDown();
  } else if (el instanceof HTMLInputElement && el.type === "radio") {
    const group = [...document.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${el.name}"]`)].filter((o) => !o.disabled);
    const next = group[group.indexOf(el) + dx];
    if (!next) return false;
    next.click();
    reach(next);
    return true;
  } else if (el instanceof HTMLSelectElement) el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + dx));
  else if (el.closest(MAP)) return false;
  else {
    const code = dx > 0 ? "ArrowRight" : "ArrowLeft";
    return !el.dispatchEvent(new KeyboardEvent("keydown", { code, key: code, bubbles: true, cancelable: true }));
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function reach(el: HTMLElement | undefined): void {
  byKey = true;
  el?.focus();
  el?.scrollIntoView({ block: "nearest" });
}

export function padMove(roots: Element[], dx: number, dy: number): void {
  const at = focused(roots);
  if (at && dx && turn(at, dx)) return;
  const stops = stopsIn(roots);
  if (!at) return reach(stops.find((el) => el.matches(".primary")) ?? stops[0]);
  const others = stops.filter((el) => el !== at);
  const i = nextInDirection(
    others.map((el) => el.getBoundingClientRect()),
    at.getBoundingClientRect(),
    dx,
    dy,
  );
  if (i >= 0) reach(others[i]);
}

export const padReached = (roots: readonly Element[]): boolean => focused(roots) !== null;

export const padLeave = (roots: readonly Element[]): void => focused(roots)?.blur();

export function padPress(roots: Element[]): void {
  const at = focused(roots);
  if (at) at.click();
  else if (stopsIn(roots).length) padMove(roots, 0, 1);
  else padClose(roots);
}

export function padClose(roots: readonly Element[]): void {
  const at = focused(roots) ?? roots[0] ?? document.body;
  for (const type of ["keydown", "keyup"]) at.dispatchEvent(new KeyboardEvent(type, { code: "Escape", key: "Escape", bubbles: true, cancelable: true }));
}

const SCROLLER_AGE_MS = 250;
let scroller: Element | null = null;
let scrollerFrom: Element | null = null;
let scrollerAt = -Infinity;

function findScroller(roots: readonly Element[], from: Element | null): Element | null {
  let el = from;
  while (el && el.scrollHeight <= el.clientHeight + 1) el = el.parentElement;
  if (el) return el;
  for (const q of roots[0]?.querySelectorAll("*") ?? []) if (q.scrollHeight > q.clientHeight + 1 && getComputedStyle(q).overflowY !== "visible") return q;
  return null;
}

export function padScroll(roots: readonly Element[], px: number): void {
  const from = focused(roots) ?? roots[0] ?? null;
  const now = performance.now();
  if (from !== scrollerFrom || now - scrollerAt > SCROLLER_AGE_MS) {
    scroller = findScroller(roots, from);
    scrollerFrom = from;
    scrollerAt = now;
  }
  scroller?.scrollBy(0, px);
}

export const usingKeys = (): boolean => byKey;

export function focusFirst(panel: Element): void {
  if (byKey) stopsIn([panel])[0]?.focus();
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (byKey = false), true);
  window.addEventListener("focusin", (e) => (reached = byKey ? e.target : null), true);
  window.addEventListener(
    "keydown",
    (e) => {
      // the touch buttons send made-up keys
      if (!e.isTrusted && TOUCH) return;
      byKey = true;
      if (physicalCode(e) === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) moveFocus(e);
    },
    true,
  );
}
