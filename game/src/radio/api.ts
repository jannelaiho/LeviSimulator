interface RadioCtl {
  toggle(): number;
  volume(): number;
  inCab(s: unknown): boolean;
}
let ctl: RadioCtl | null = null;
export function setRadioCtl(c: RadioCtl): void {
  ctl = c;
}
export function toggleRadio(): number {
  return ctl ? ctl.toggle() : -1;
}
export function radioVolume(): number {
  return ctl ? ctl.volume() : 0;
}
export function radioAvailable(s: unknown): boolean {
  return !!ctl && ctl.inCab(s);
}
