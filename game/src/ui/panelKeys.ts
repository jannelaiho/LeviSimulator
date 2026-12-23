import { TOUCH } from "./device";
import { isTextField } from "./typing";

/** In front first. A panel that takes every key itself (webcams, the pause menu, the camera and its post sheet) is not listed. */
const MODAL = [
  ".loading.failed",
  ".snd-panel.show",
  ".pf-code.show",
  ".pf-creator.show",
  ".overlay.help.show",
  ".gift-screen",
  ".air-invite",
  ".map2.show",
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
  stops[nextStop(stops.indexOf(document.activeElement as HTMLElement), e.shiftKey ? -1 : 1, stops.length)].focus();
}

/** Enter and Space belong to a control the player moved to with the keys, not to the chat or a jump. */
export function pressesControl(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.target !== reached || (e.code !== "Enter" && e.code !== "NumpadEnter" && e.code !== "Space")) return false;
  const t = e.target;
  return t instanceof HTMLElement && !isTextField(t) && t.matches(STOPS) && seen(t);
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
      if (e.code === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) moveFocus(e);
    },
    true,
  );
}
