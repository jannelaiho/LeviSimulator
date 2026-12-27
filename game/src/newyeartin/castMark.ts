import { winter } from "../season/winter";

export const tinMark = (): string => `levi.tin.${winter()}`;

export function markTinCast(): void {
  try {
    localStorage.setItem(tinMark(), "1");
  } catch {}
}
