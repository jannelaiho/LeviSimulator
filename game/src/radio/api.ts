/**
 * (radio) Tiny API for UI code (touch buttons): no audio imports, safe to import anywhere. The radio registers
 * itself here when installed (src/radio/index.ts installRadio).
 */
interface RadioCtl {
  toggle(): number;
  inCab(s: unknown): boolean;
}
let ctl: RadioCtl | null = null;
/** (internal) set by installRadio */
export function setRadioCtl(c: RadioCtl): void {
  ctl = c;
}
/** Cycle the car radio: low -> loud -> off. Returns the new level (0 off, 1 low, 2 loud), or -1 if no radio. */
export function toggleRadio(): number {
  return ctl ? ctl.toggle() : -1;
}
/** Is there a radio to toggle (you are in a vehicle with a cab, or a taxi)? Pass the SimState. */
export function radioAvailable(s: unknown): boolean {
  return !!ctl && ctl.inCab(s);
}
