import type { ActionKind } from "../player/actionKind";
import type { Stow } from "../player/stow";

export function skisPillLabel(worn: boolean, label: string, lastOff: string): string {
  return (label || (worn ? lastOff || "Skis off" : "")).replace("Snowboard", "Board");
}

const PILL_LAYOUTS = new Set(["foot", "ski", "seated", "lift", "drive"]);

export function skisPillShown(mode: string, label: string, kind: ActionKind | null, sameAsE: boolean, layout = "foot"): boolean {
  if (!label || sameAsE || !PILL_LAYOUTS.has(layout)) return false;
  if (mode === "ski") return true;
  return mode === "walk" && kind === "skisOn";
}

/** The words of the button that takes the skis button's place where no skis can be put on; "" hides it. */
export function stowLabel(stow: Stow | null, skisHold: string, skisShown: boolean, fighting: boolean, layout: string): string {
  if (!stow || skisShown || fighting || layout !== "foot") return "";
  return stow === "down" ? "put down" : skisHold;
}

/** Beside a rack the skis button also says what holding it does. */
export const rackCaption = (skisHold: string, skisShown: boolean): string => (skisShown && skisHold.endsWith("in the rack") ? `Hold: ${skisHold}` : "");

const SETTLE_MS = 500;
/** A longer gap between frames is a menu, another app or a locked phone. */
const LONGEST_FRAME_MS = 250;

/** The words beside a button: each is shown until it has been in sight for `ms`, once. */
export class CaptionOnce {
  private label = "";
  private since = 0;
  private last = 0;
  private shown = 0;
  private seen = new Set<string>();

  constructor(private ms: number) {}

  /** Call every frame. True when the label changed. */
  set(label: string, now: number, inSight = true): boolean {
    if (this.label && inSight) {
      this.shown += Math.min(now - this.last, LONGEST_FRAME_MS);
      if (this.shown >= this.ms) this.seen.add(this.label);
    }
    this.last = now;
    if (label === this.label) return false;
    this.label = label;
    this.since = now;
    this.shown = 0;
    return true;
  }

  read(): boolean {
    return this.seen.has(this.label);
  }

  /** False just after a change, so that a double tap does not also do what the button turned into. */
  settled(now: number): boolean {
    return now - this.since >= SETTLE_MS;
  }
}
