/** Opens or closes a panel. It is still drawn on its way out (ui/motion.css), so it lets go of the keys and the mouse at once. */
export function setShown(el: HTMLElement, on: boolean): void {
  el.classList.toggle("show", on);
  el.inert = !on;
}

const pct = (part: number, whole: number): string => `${Math.max(0, (100 * part) / whole).toFixed(2)}%`;

/** The clip that leaves only `r` of a screen of w by h. */
export const insetOf = (r: { left: number; top: number; right: number; bottom: number }, w: number, h: number): string =>
  `${pct(r.top, h)} ${pct(w - r.right, w)} ${pct(h - r.bottom, h)} ${pct(r.left, w)}`;
