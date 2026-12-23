const NOTCH = 1.12;

/** A mouse wheel's notch for two fingers that have moved from `was` to `now` pixels apart: apart zooms in. */
export function pinchNotch(was: number, now: number): -1 | 0 | 1 {
  if (now > was * NOTCH) return -1;
  return now * NOTCH < was ? 1 : 0;
}
