import { closeAudioSettings } from "./audioSettings";

export interface PopCard {
  isOpen(): boolean;
  /** shows the card the caller has filled; an auto card fades after `showS` seconds, waiting while the pointer is on it */
  show(auto: boolean): void;
  hide(): void;
}

/** The open, auto-fade, hover-hold and Esc handling shared by the day cards. */
export function popCard(card: HTMLElement, showS: number): PopCard {
  let open = false;
  let fadeT = 0;
  let hover = false;
  card.addEventListener("pointerenter", () => (hover = true));
  card.addEventListener("pointerleave", () => (hover = false));

  function hide(): void {
    open = false;
    clearTimeout(fadeT);
    card.classList.remove("show");
    card.replaceChildren();
  }

  function show(auto: boolean): void {
    closeAudioSettings();
    open = true;
    hover = false;
    card.classList.add("show");
    clearTimeout(fadeT);
    if (!auto) return;
    const wait = (): void => {
      if (hover) fadeT = window.setTimeout(wait, 1500);
      else hide();
    };
    fadeT = window.setTimeout(wait, showS * 1000);
  }

  // Esc closes the card before it reaches anything else
  addEventListener(
    "keydown",
    (e) => {
      if (open && e.code === "Escape") {
        e.stopImmediatePropagation();
        hide();
      }
    },
    true,
  );

  return { isOpen: () => open, show, hide };
}
