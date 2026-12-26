import { TOUCH } from "./device";
import { type KeyMap, keyMap, keyMapVersion, keyOf, keysMoved, onKeyMap, physicalCode, physicalKey, printedOn } from "./keyBinds";
import { relabelOwn } from "./ownKeys";
import { type PadButtons, type PadKind, PadNames } from "./padNames";

export type KeyLayout = "" | "azerty" | "qwertz";

const STORE = "levisim.keys";
const PRINTED: Record<KeyLayout, Record<string, string>> = {
  "": {},
  azerty: { Q: "A", A: "Q", W: "Z", Z: "W", M: "," },
  qwertz: { Y: "Z", Z: "Y" },
};
const CAPS: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  IntlBackslash: "‹",
  ShiftLeft: "Shift",
  ShiftRight: "Right Shift",
  PageUp: "Page up",
  PageDown: "Page down",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num −",
  NumpadMultiply: "Num ×",
  NumpadDivide: "Num ÷",
  NumpadDecimal: "Num .",
  NumpadComma: "Num ,",
};
const FRENCH_CAPS: Record<string, string> = { Comma: ";", Period: ":", Semicolon: "M" };
/** Names stand in HTML as well as in plain text. */
const IN_HTML: Record<string, string> = { "<": "‹", ">": "›", "&": "＆", '"': "”" };
// a lone A is usually the English word, so in running text it counts only beside another steering key
const IN_TEXT = /(?<![\p{L}\p{N}€'’-])(?:WASD|[QWZYM]|A(?=\s?\/?\s?[SD](?![\p{L}\p{N}])))(?![\p{L}\p{N}'’-])/gu;

/** The layout a letter key gives away, or null when it says nothing about the current one. */
export function layoutAfter(now: KeyLayout, code: string, key: string): KeyLayout {
  const typed = key.toUpperCase();
  if (typed.length !== 1 || !/^Key[A-Z]$/.test(code) || !/[A-Z]/.test(typed)) return now;
  const cap = code[3];
  for (const layout of ["azerty", "qwertz"] as const) if (PRINTED[layout][cap] === typed) return layout;
  return typed === cap && PRINTED[now][cap] ? "" : now;
}

export function relabel(text: string, layout: KeyLayout): string {
  if (!layout) return text;
  const printed = PRINTED[layout];
  const swap = (keys: string): string => keys.replace(/[A-Z]/g, (c) => printed[c] ?? c);
  return text.replace(/<[^>]*>|[^<]+/g, (part) => {
    if (part[0] === "<") return part;
    return part.trim() === "A" ? swap(part) : part.replace(IN_TEXT, swap);
  });
}

function stored(): KeyLayout {
  try {
    const v = localStorage.getItem(STORE);
    return v === "azerty" || v === "qwertz" ? v : "";
  } catch {
    return "";
  }
}

let layout: KeyLayout = stored();
let pad: PadNames | null = null;
const listeners = new Set<() => void>();

if (typeof window !== "undefined")
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.isTrusted || !e.key || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const next = layoutAfter(layout, physicalCode(e), physicalKey(e));
      if (next === layout) return;
      layout = next;
      try {
        localStorage.setItem(STORE, layout);
      } catch {}
      for (const f of listeners) f();
    },
    true,
  );

onKeyMap(() => {
  for (const f of listeners) f();
});

/** Changes whenever the key names do. */
export const keyLayout = (): string => pad?.kind ?? (keyMapVersion() ? `${layout}${keyMapVersion()}` : layout);

function printed(code: string): string {
  const told = printedOn(code);
  if (told) return IN_HTML[told] ?? told;
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter) return PRINTED[layout][letter] ?? letter;
  return (layout === "azerty" ? FRENCH_CAPS[code] : undefined) ?? CAPS[code] ?? code.replace(/^Numpad(?=\d)/, "Num ");
}

/** What is printed on the key that presses `game`, a key of the game such as "KeyE". */
export const keyName = (game: string, map: KeyMap = keyMap()): string => printed(keyOf(map, game));

/** The key that zooms a map: the one that types the sign, or the one it was swapped with. */
export function zoomKey(sign: "+" | "−"): string {
  const typed = sign === "+" ? ["+", "="] : ["-"];
  const moved = Object.keys(keyMap()).find((code) => typed.includes(printedOn(code) ?? ""));
  return moved ? keyName(moved) : sign;
}

const ownName = (key: string): string => keyName(key.length === 1 ? `Key${key}` : key === "Shift" ? "ShiftLeft" : key);

/** Texts name the controller's buttons from now on, or the keys again with null. */
export function namePadButtons(kind: PadKind | null): void {
  if ((pad?.kind ?? null) === kind) return;
  pad = kind && new PadNames(kind);
  for (const f of listeners) f();
}

/** The buttons of the controller in use, or null while the keys are. */
export const padButtons = (): PadButtons | null => pad?.buttons ?? null;

/** What picks the entry at `i` (from 0) of a short numbered list. */
export const pickName = (i: number): string => (TOUCH ? undefined : pad?.pick(i)) ?? String(i + 1);

/** Key names in a text or in HTML, as printed on the player's own keyboard. Touch texts are left alone: there Q and E become the names of buttons. */
export const keyText = (text: string): string => (TOUCH ? text : pad ? pad.relabel(text) : keysMoved() ? relabelOwn(text, ownName) : relabel(text, layout));

/** Runs now and again whenever the keyboard turns out to have another layout or the player moves a key. */
export function withKeyLayout(draw: () => void): () => void {
  listeners.add(draw);
  draw();
  return () => void listeners.delete(draw);
}
