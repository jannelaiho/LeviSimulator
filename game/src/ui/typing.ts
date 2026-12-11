/** Keys that edit text in a focused field. They belong to the field, never to a game hotkey, even when the field's
 * own handler forgets to stop them. Escape, Enter and Up/Down stay with the game so overlays can close and move focus. */
const EDIT_KEYS = new Set(["Backspace", "Delete", "Tab", "ArrowLeft", "ArrowRight", "Home", "End"]);
const TEXT_TYPES = new Set(["text", "search", "email", "url", "tel", "password", "number"]);

export function isTextField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === "TEXTAREA") return true;
  return t instanceof HTMLInputElement && TEXT_TYPES.has(t.type);
}

/** True when this key press edits the text of a focused field. */
export function typesIntoField(e: KeyboardEvent): boolean {
  // an IME composing a word reports key "Process" with the code of the physical key
  return isTextField(e.target) && (e.isComposing || e.key === "Process" || e.key.length === 1 || EDIT_KEYS.has(e.key));
}
