const EDIT_KEYS = new Set(["Backspace", "Delete", "Tab", "ArrowLeft", "ArrowRight", "Home", "End"]);
const TEXT_TYPES = new Set(["text", "search", "email", "url", "tel", "password", "number"]);

export function isTextField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === "TEXTAREA") return true;
  return t instanceof HTMLInputElement && TEXT_TYPES.has(t.type);
}

// Firefox: "/" and "'" open its Quick Find bar, a lone Alt its menu bar, and both take the keyboard from the game
const FIND_KEYS = new Set(["/", "'"]);

export function takenByBrowser(e: KeyboardEvent, playing: boolean): boolean {
  if (isTextField(e.target)) return false;
  return (FIND_KEYS.has(e.key) && !e.ctrlKey && !e.metaKey) || (e.key === "Alt" && playing);
}

export function typesIntoField(e: KeyboardEvent): boolean {
  return isTextField(e.target) && (e.isComposing || e.key === "Process" || e.key.length === 1 || EDIT_KEYS.has(e.key));
}
