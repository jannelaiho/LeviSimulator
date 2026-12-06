/**
 * The decisions behind the choice wheel (src/ui/choiceWheel.ts), with no DOM: how a long menu line becomes a wheel
 * label, how a long list becomes a ring of groups that the number keys can still reach, and what each key does.
 * tests/choicewheel-unit.mjs runs it in Node.
 */
import { stripEmoji } from "./theme";
import { FLAT_MAX, layoutWheel, type WheelGroup, type WheelNode } from "./wheelKeys";

/** characters a wheel label may have: two lines of the slot's condensed capitals */
export const LABEL_MAX = 22;

/**
 * A short wheel label for a long menu line: emoji go, then a "(…)" aside, then what follows the first ", ", " & ",
 * " with ", " + " or ": ", until it fits; as a last resort it is cut at a word with "…". The full line is still
 * shown in the hub while the slot is highlighted.
 */
export function shortLabel(label: string, max = LABEL_MAX): string {
  let s = stripEmoji(label).trim();
  if (s.length <= max) return s;
  s = s.replace(/\s*\([^)]*\)/g, "").trim();
  for (const sep of [": ", ", ", " & ", " with ", " + ", " · ", " — ", " - "]) {
    if (s.length <= max) break;
    const i = s.indexOf(sep);
    // "Erä-Pöllö: day permit" keeps what comes after the colon; the others keep what comes before
    if (i > 0) s = sep === ": " ? s.slice(i + 2) : s.slice(0, i);
  }
  s = s.trim();
  if (s.length <= max) return s.charAt(0).toUpperCase() + s.slice(1);
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[\s,.:;&+-]+$/, "")}…`;
}

/**
 * The top ring of a grouped wheel, or null for a flat one (FLAT_MAX entries or fewer). Like layoutWheel, but the top
 * ring never holds more than FLAT_MAX nodes, so keys 1–9 and 0 reach every one: lone entries that would crowd it
 * go into the `rest` group, then the smallest groups do.
 */
export function layoutChoices(
  entries: readonly { group?: string }[],
  groupList: readonly { id: string; label: string; icon?: string }[],
  restGroup: { id: string; label: string; icon?: string },
): WheelNode[] | null {
  const groups: WheelGroup[] = groupList.map((g) => ({ icon: "", ...g }));
  const rest: WheelGroup = { icon: "", ...restGroup };
  let nodes = layoutWheel(entries, groups, rest);
  if (!nodes || nodes.length <= FLAT_MAX) return nodes;
  const regroup = entries.map((e) => ({ group: e.group }));
  const known = new Set(groups.map((g) => g.id));
  // lone entries first (they are what crowds a ring), then the smallest groups, until it fits
  const sizes = new Map<string, number>();
  for (const e of regroup) {
    const g = e.group && known.has(e.group) ? e.group : rest.id;
    sizes.set(g, (sizes.get(g) ?? 0) + 1);
  }
  const order = [...sizes.entries()].filter(([g]) => g !== rest.id).sort((a, b) => a[1] - b[1]);
  for (const [g] of order) {
    for (const e of regroup) if (e.group === g) e.group = rest.id;
    nodes = layoutWheel(regroup, groups, rest);
    if (!nodes || nodes.length <= FLAT_MAX) return nodes;
  }
  return nodes;
}

/** What a key does on an open choice wheel. */
export type ChoiceKey = { a: "pick"; i: number } | { a: "step"; d: 1 | -1 } | { a: "commit" } | { a: "back" } | { a: "leave" } | { a: "none" };

/**
 * Keys on an open choice wheel. Digits choose a slot at once (1–9, 0 = the 10th); W A S D / arrows step the highlight
 * round the ring (S D ↓ → clockwise); Enter chooses the highlight; E chooses a highlight made with those keys, or
 * leaves; Esc goes back a ring (or to what opened this wheel), then leaves; Backspace only goes back.
 */
export function choiceKey(code: string, o: { highlighted: boolean; keyHighlighted: boolean; canBack: boolean; slots: number }): ChoiceKey {
  const d = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (d) {
    const i = (Number(d[1]) + 9) % 10;
    return i < o.slots ? { a: "pick", i } : { a: "none" };
  }
  switch (code) {
    case "KeyS":
    case "KeyD":
    case "ArrowDown":
    case "ArrowRight":
      return { a: "step", d: 1 };
    case "KeyW":
    case "KeyA":
    case "ArrowUp":
    case "ArrowLeft":
      return { a: "step", d: -1 };
    case "Enter":
    case "NumpadEnter":
      return o.highlighted ? { a: "commit" } : { a: "none" };
    case "KeyE":
      // only a highlight made with the keys: a mouse resting on a slot must not buy it when you press E to leave
      return o.keyHighlighted ? { a: "commit" } : { a: "leave" };
    case "Escape":
      return o.canBack ? { a: "back" } : { a: "leave" };
    case "Backspace":
      return o.canBack ? { a: "back" } : { a: "none" };
  }
  return { a: "none" };
}

/** The next enabled slot from `from` in direction d (from -1 = nothing highlighted yet), or -1 if none is enabled. */
export function stepSlot(disabled: readonly boolean[], from: number, d: 1 | -1): number {
  const n = disabled.length;
  if (!n) return -1;
  let i = from < 0 ? (d > 0 ? -1 : n) : from;
  for (let k = 0; k < n; k++) {
    i = (i + d + n) % n;
    if (!disabled[i]) return i;
  }
  return -1;
}
