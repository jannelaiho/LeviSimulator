interface RadioCtl {
  toggle(): number;
  inCab(s: unknown): boolean;
}
let ctl: RadioCtl | null = null;
export function setRadioCtl(c: RadioCtl): void {
  ctl = c;
}
export function toggleRadio(): number {
  return ctl ? ctl.toggle() : -1;
}
export function radioAvailable(s: unknown): boolean {
  return !!ctl && ctl.inCab(s);
}
