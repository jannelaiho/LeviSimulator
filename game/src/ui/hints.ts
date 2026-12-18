import { TOUCH } from "./device";

export function phoneRoute(rest: string): string {
  return TOUCH ? `Phone → ${rest}` : `Phone (P) → ${rest}`;
}
