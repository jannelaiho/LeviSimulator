import { filmPlaying } from "../cutscene/holdSkip";
import { closeAudioSettings } from "./audioSettings";
import { focusFirst } from "./panelKeys";

export interface PopCard {
  isOpen(): boolean;
  show(auto: boolean): void;
  hide(): void;
}

let hideShown: (() => void) | null = null;
let asked = false;
export const popCardOpen = (): boolean => hideShown !== null;
export const askedCardOpen = (): boolean => asked;
export const closePopCard = (): void => hideShown?.();

export function popCard(card: HTMLElement, showS: number): PopCard {
  let open = false;
  let fadeT = 0;
  let hover = false;
  card.addEventListener("pointerenter", () => (hover = true));
  card.addEventListener("pointerleave", () => (hover = false));

  function hide(): void {
    if (hideShown === hide) (hideShown = null), (asked = false);
    open = false;
    clearTimeout(fadeT);
    card.classList.remove("show");
    card.replaceChildren();
  }

  function show(auto: boolean): void {
    closeAudioSettings();
    if (hideShown !== hide) hideShown?.();
    hideShown = hide;
    asked = !auto;
    open = true;
    hover = false;
    card.classList.add("show");
    clearTimeout(fadeT);
    if (!auto) return focusFirst(card);
    const wait = (): void => {
      if (hover || filmPlaying()) fadeT = window.setTimeout(wait, 1500);
      else hide();
    };
    fadeT = window.setTimeout(wait, showS * 1000);
  }

  addEventListener(
    "keydown",
    (e) => {
      if (open && e.code === "Escape" && !filmPlaying()) {
        e.stopImmediatePropagation();
        hide();
      }
    },
    true,
  );

  return { isOpen: () => open, show, hide };
}
