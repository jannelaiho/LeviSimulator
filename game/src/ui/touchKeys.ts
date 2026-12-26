const KEY_OF: Record<string, string> = {
  Space: " ",
  Escape: "Escape",
  Enter: "Enter",
  Tab: "Tab",
  ShiftLeft: "Shift",
  Backspace: "Backspace",
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
};
const keyOf = (code: string): string => (/^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : /^Digit\d$/.test(code) ? code[5] : (KEY_OF[code] ?? code));

const held = new Set<string>();
export function sendKey(code: string, down: boolean): void {
  if (down) held.add(code);
  else if (!held.delete(code)) return;
  document.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, key: keyOf(code), bubbles: true, cancelable: true }));
}
export const keyHeld = (code: string): boolean => held.has(code);
export function tapKey(code: string): void {
  sendKey(code, true);
  sendKey(code, false);
}
export function releaseAll(): void {
  for (const c of [...held]) sendKey(c, false);
}
export function mouse(type: string, target: EventTarget, x: number, y: number, extra: Record<string, number> = {}): void {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === "mouseup" ? 0 : 1 });
  for (const k in extra) Object.defineProperty(ev, k, { value: extra[k] });
  target.dispatchEvent(ev);
}
