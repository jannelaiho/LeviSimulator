import { TOUCH } from "../ui/device";
import { keyText } from "../ui/keyLayout";

export const keyHint = (key: string, word: string, touch = TOUCH): string =>
  touch ? `<span class="k"><b data-code="Key${key}">${word}</b></span>` : `<span class="k"><b>${keyText(key)}</b>${word}</span>`;

export function keyCodeOf(cap: HTMLElement): string | null {
  if (cap.dataset.code) return cap.dataset.code;
  const k = (cap.textContent ?? "").trim();
  if (/^[1-9]$/.test(k)) return `Digit${k}`;
  if (/^[A-Z]$/i.test(k)) return `Key${k.toUpperCase()}`;
  if (/^space$/i.test(k)) return "Space";
  if (/^esc$/i.test(k)) return "Escape";
  if (/^enter$/i.test(k)) return "Enter";
  return null;
}
