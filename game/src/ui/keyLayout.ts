import { TOUCH } from "./device";

export type KeyLayout = "" | "azerty" | "qwertz";

const STORE = "levisim.keys";
const PRINTED: Record<KeyLayout, Record<string, string>> = {
  "": {},
  azerty: { Q: "A", A: "Q", W: "Z", Z: "W", M: "," },
  qwertz: { Y: "Z", Z: "Y" },
};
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
const listeners = new Set<() => void>();

if (typeof window !== "undefined")
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.isTrusted || !e.key || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const next = layoutAfter(layout, e.code, e.key);
      if (next === layout) return;
      layout = next;
      try {
        localStorage.setItem(STORE, layout);
      } catch {}
      for (const f of listeners) f();
    },
    true,
  );

export const keyLayout = (): KeyLayout => layout;

/** Key names in a text or in HTML, as printed on the player's own keyboard. Touch texts are left alone: there Q and E become the names of buttons. */
export const keyText = (text: string): string => (TOUCH ? text : relabel(text, layout));

/** Runs now and again whenever the keyboard turns out to have another layout. */
export function withKeyLayout(draw: () => void): () => void {
  listeners.add(draw);
  draw();
  return () => void listeners.delete(draw);
}
