import { isTextField } from "./typing";

/** Which key of the game each moved key of the keyboard presses. Always a swap round, so no key of the game is ever left without one. */
export type KeyMap = Readonly<Record<string, string>>;

export interface PressedKey {
  code: string;
  /** what is printed on it, as far as the press tells */
  label: string;
}

export type Refusal = "fixed" | "arrows" | "digits" | "chat" | "accent" | "browser";

const STORE = "levisim.keybinds";
const PLAIN = new Set(["Backquote", "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Comma", "Period", "Slash"]);
const MOVABLE =
  /^(?:Key[A-Z]|Numpad(?:\d|Add|Subtract|Multiply|Divide|Decimal|Comma)|Intl\w+|Space|Tab|Shift(?:Left|Right)|Insert|Delete|Home|End|Page(?:Up|Down))$/;
const SHIFTS = ["ShiftLeft", "ShiftRight"];

export const movable = (code: string): boolean => MOVABLE.test(code) || PLAIN.has(code);

export function refusal(code: string, key: string): Refusal | null {
  if (/^(?:Escape|Enter|NumpadEnter|Backspace)$/.test(code)) return "fixed";
  if (code.startsWith("Arrow")) return "arrows";
  if (/^Digit\d$/.test(code)) return "digits";
  if (key === "/") return "chat";
  if (key === "Dead") return "accent";
  return movable(code) ? null : "browser";
}

export const pressedBy = (map: KeyMap, code: string): string => map[code] ?? code;

export const keyOf = (map: KeyMap, game: string): string => {
  for (const code in map) if (map[code] === game) return code;
  return game;
};

/** The key `code` presses `game` from now on, and what it pressed before goes to the key that `game` had. */
export function swapped(map: KeyMap, game: string, code: string): Record<string, string> {
  const next = { ...map, [keyOf(map, game)]: pressedBy(map, code), [code]: game };
  for (const k in next) if (next[k] === k) delete next[k];
  return next;
}

/** For the right hand: I J K L walk, and what lay around the left hand lies around them. */
const RIGHT_HAND: [string, string][] = [
  ["KeyW", "KeyI"],
  ["KeyA", "KeyJ"],
  ["KeyS", "KeyK"],
  ["KeyD", "KeyL"],
  ["KeyE", "KeyO"],
  ["KeyQ", "KeyU"],
  ["KeyR", "KeyP"],
  ["KeyF", "KeyH"],
  ["KeyC", "KeyN"],
  ["KeyV", "KeyM"],
  ["KeyG", "KeyY"],
  ["KeyT", "KeyB"],
  ["Tab", "Period"],
];

export const rightHand = (): Record<string, string> => Object.fromEntries(RIGHT_HAND.flatMap(([a, b]) => [[a, b] as const, [b, a] as const]));

const isSwapRound = (map: Record<string, unknown>): map is Record<string, string> => {
  const from = Object.keys(map);
  const to = new Set(Object.values(map));
  return to.size === from.length && from.every((c) => movable(c) && to.has(c));
};

const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function load(): { map: Record<string, string>; labels: Record<string, string> } {
  try {
    const kept = record(JSON.parse(localStorage.getItem(STORE) ?? "null"));
    const map = record(kept.map);
    const labels = Object.entries(record(kept.labels)).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].length <= 2);
    if (isSwapRound(map)) return { map, labels: Object.fromEntries(labels) };
  } catch {}
  return { map: {}, labels: {} };
}

let { map, labels } = load();
let version = 0;
let kept = true;
const listeners = new Set<() => void>();

export const keyMap = (): KeyMap => map;
export const keysMoved = (): boolean => Object.keys(map).length > 0;
/** False when the browser refused to store the last change. */
export const keysKept = (): boolean => kept;
/** Goes up with every change. */
export const keyMapVersion = (): number => version;
export const printedOn = (code: string): string | undefined => labels[code];
export const onKeyMap = (f: () => void): void => void listeners.add(f);

function change(next: Record<string, string>, printed: Record<string, string>): void {
  map = next;
  labels = printed;
  version++;
  try {
    if (keysMoved()) localStorage.setItem(STORE, JSON.stringify({ map, labels }));
    else localStorage.removeItem(STORE);
    kept = true;
  } catch {
    kept = false;
  }
  for (const f of listeners) f();
}

export function moveKey(game: string, to: PressedKey): void {
  change(swapped(map, game, to.code), to.label ? { ...labels, [to.code]: to.label } : labels);
}

export const useKeyMap = (next: Record<string, string>): void => change(next, labels);

const down = new Map<string, string>();
let last: { e: KeyboardEvent; code: string; key: string; shift: boolean } | null = null;
let asked: ((key: PressedKey | null, why: Refusal | null) => void) | null = null;
let swallow = "";

/** The key that was really pressed, for what follows the keyboard and not the game. */
export const physicalCode = (e: KeyboardEvent): string => (last?.e === e ? last.code : e.code);
export const physicalKey = (e: KeyboardEvent): string => (last?.e === e ? last.key : e.key);
export const physicalShift = (e: KeyboardEvent): boolean => (last?.e === e ? last.shift : e.shiftKey);

/** The next key goes to `f` instead of the game: the key, or null for Esc. A key that cannot be used is told with the reason, and the next one is waited for. */
export function askForKey(f: (key: PressedKey | null, why: Refusal | null) => void): void {
  asked = f;
}

export const stopAsking = (): void => void (asked = null);

function answer(e: KeyboardEvent): void {
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat) return;
  swallow = e.code;
  const f = asked!;
  if (e.code === "Escape") {
    asked = null;
    return f(null, null);
  }
  const why = e.ctrlKey || e.metaKey || e.altKey ? "browser" : refusal(e.code, e.key);
  if (why) return f(null, why);
  asked = null;
  const upper = e.key.toUpperCase();
  const typed = upper.length === 1 ? upper : e.key;
  f({ code: e.code, label: /^[\p{L}\p{P}\p{S}]$/u.test(typed) && !e.code.startsWith("Numpad") ? typed : "" }, null);
}

/** What the key of the game types, or nothing where only the keyboard's maker knows. */
function typedBy(game: string): string {
  if (game === "Space") return " ";
  if (SHIFTS.includes(game)) return "Shift";
  if (game.startsWith("Key")) return game.slice(3).toLowerCase();
  return game === "Tab" ? game : (labels[game]?.toLowerCase() ?? "");
}

function translate(e: KeyboardEvent): void {
  const code = e.code;
  let game: string | undefined;
  if (e.type === "keyup") {
    game = down.get(code);
    down.delete(code);
  } else if (e.repeat && down.has(code)) game = down.get(code);
  else if (!isTextField(e.target) && !e.ctrlKey && !e.metaKey) down.set(code, (game = pressedBy(map, code)));
  const shift = e.shiftKey;
  last = { e, code, key: e.key, shift };
  if (game !== undefined && game !== code) {
    Object.defineProperty(e, "code", { value: game, configurable: true });
    Object.defineProperty(e, "key", { value: typedBy(game), configurable: true });
    const t = e.target;
    const picks = t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === "range");
    // Firefox searches the page with ', and Page down scrolls. Space may still press the control in focus
    if (code !== "Space" && !picks) e.preventDefault();
  }
  if (SHIFTS.some((s) => map[s])) {
    let held = false;
    for (const g of down.values()) held ||= SHIFTS.includes(g);
    if (held !== shift) Object.defineProperty(e, "shiftKey", { value: held, configurable: true });
  }
}

if (typeof window !== "undefined") {
  // start.ts loads this file first: every other listener reads the key after it
  const first = (e: KeyboardEvent): void => {
    if (asked && e.type === "keydown" && (e.isTrusted || e.code === "Escape")) return answer(e);
    if (swallow && e.type === "keyup" && e.code === swallow) {
      swallow = "";
      e.preventDefault();
      return e.stopImmediatePropagation();
    }
    // the touch buttons and a controller already press the game's own keys
    if (e.isTrusted && (down.size || keysMoved())) translate(e);
  };
  window.addEventListener("keydown", first, true);
  window.addEventListener("keyup", first, true);
  window.addEventListener("blur", () => {
    down.clear();
    swallow = "";
  });
}
