import { TOUCH } from "./device";

/** "Phone (P) → X" on a keyboard, "Phone → X" on a touch device, where there is no key to name */
export function phoneRoute(rest: string): string {
  return TOUCH ? `Phone → ${rest}` : `Phone (P) → ${rest}`;
}
