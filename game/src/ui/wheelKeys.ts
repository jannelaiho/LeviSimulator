/**
 * (wheelkeys) One key per visible slot, for the radial wheels, the choice wheel and the phone home screen.
 *
 *   slotKey(i)        the key label of entry i: "1".."9", then "0" for the 10th; past ten a letter from `letters` (or "")
 *   keyIndex(code)    the inverse for a KeyboardEvent.code: Digit1 → 0 … Digit9 → 8, Digit0 → 9, letters → 10+
 *   stepSlot(...)     arrows / WASD: the next selectable slot round the ring, skipping disabled ones
 *   layoutWheel(...)  a wheel with more than FLAT_MAX entries becomes a ring of groups (each at most RING_MAX
 *                     entries), so any entry is at most two key presses away; FLAT_MAX or fewer stays one flat ring.
 *
 * Pure (no DOM): tests/wheelkeys-unit.mjs runs it in Node.
 */

/** a flat ring up to this many entries (keys 1–9 then 0) */
export const FLAT_MAX = 10;
/** a ring in a grouped wheel never shows more than this */
export const RING_MAX = 9;

/** The key shown on entry i (0-based). "" = no key (reach it with arrows / the mouse). */
export function slotKey(i: number, letters = ""): string {
  if (i < 0) return "";
  if (i < 9) return String(i + 1);
  if (i === 9) return "0";
  return letters[i - 10] ?? "";
}

/** Entry index for a key code (inverse of slotKey), or -1. */
export function keyIndex(code: string, letters = ""): number {
  const d = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (d) return (Number(d[1]) + 9) % 10;
  const k = /^Key([A-Z])$/.exec(code);
  if (k && letters) {
    const j = letters.indexOf(k[1]);
    if (j >= 0) return 10 + j;
  }
  return -1;
}

/**
 * Ring step for a key: arrows and WASD walk the highlight one slot at a time instead of pointing at an angle, so
 * every slot is reachable whatever the slot count. Right / Down / D / S = clockwise (+1), Left / Up / A / W = back
 * (-1), the same as the venue choice wheel. 0 = not a step key.
 */
export function stepDir(code: string): 1 | -1 | 0 {
  switch (code) {
    case "ArrowRight":
    case "ArrowDown":
    case "KeyD":
    case "KeyS":
      return 1;
    case "ArrowLeft":
    case "ArrowUp":
    case "KeyA":
    case "KeyW":
      return -1;
  }
  return 0;
}

/** The next enabled slot from `from` in direction d, wrapping (from -1 = nothing highlighted yet), or -1 if none is enabled. */
export function stepSlot(disabled: readonly boolean[], from: number, d: 1 | -1): number {
  const n = disabled.length;
  if (!n) return -1;
  let i = from < 0 || from >= n ? (d > 0 ? -1 : n) : from;
  for (let k = 0; k < n; k++) {
    i = (i + d + n) % n;
    if (!disabled[i]) return i;
  }
  return -1;
}

/**
 * Enter / E on an open wheel: whether the key chooses the highlighted slot. Enter takes any highlight; E only one
 * made with the arrows / WASD, because a locked mouse highlights a slot at the slightest movement and E is pressed
 * out of habit (to interact, or to leave a counter).
 */
export function confirmsHighlight(code: string, o: { highlighted: boolean; keyHighlighted: boolean }): boolean {
  if (code === "Enter" || code === "NumpadEnter") return o.highlighted;
  return code === "KeyE" && o.keyHighlighted;
}

/** "1–4", "1–9 · 0" … for hint lines. */
export function keysHint(n: number): string {
  return n <= 0 ? "" : n === 1 ? "1" : n <= 9 ? `1–${n}` : "1–9 · 0";
}

/** Per-entry keys for a list (phone tiles): 1–9, 0, then a letter from each name (first free one not reserved), or "". */
export function namedKeys(names: string[], reserved = ""): string[] {
  const used = new Set(reserved.toUpperCase());
  return names.map((n, i) => {
    if (i < 10) return slotKey(i);
    for (const c of n.toUpperCase().replace(/[^A-Z]/g, "") + "ABCDFGJKLNPQRUVX") {
      if (!used.has(c)) {
        used.add(c);
        return c;
      }
    }
    return "";
  });
}

export interface WheelGroup {
  id: string;
  label: string;
  icon: string;
}

/** A node on the top ring of a grouped wheel: one entry (a group of one collapses to its entry) or a group. */
export type WheelNode = { kind: "item"; item: number } | { kind: "group"; id: string; label: string; icon: string; items: number[] };

/**
 * Group entries for the top ring, or null = keep the wheel flat (FLAT_MAX or fewer entries).
 * Entries are placed by their `group` id (unknown / missing → `fallback`), groups in the order given, empty groups
 * hidden, a group of one shown as its entry, a group of more than RING_MAX split ("Pockets 1/2", "Pockets 2/2").
 */
export function layoutWheel(entries: readonly { group?: string }[], groups: readonly WheelGroup[], fallback: WheelGroup): WheelNode[] | null {
  if (entries.length <= FLAT_MAX) return null;
  const order = [...groups.filter((g) => g.id !== fallback.id), fallback];
  const known = new Set(order.map((g) => g.id));
  const buckets = new Map<string, number[]>(order.map((g) => [g.id, []]));
  entries.forEach((e, i) => buckets.get(e.group && known.has(e.group) ? e.group : fallback.id)!.push(i));
  const out: WheelNode[] = [];
  for (const g of order) {
    const items = buckets.get(g.id)!;
    if (!items.length) continue;
    if (items.length === 1) {
      out.push({ kind: "item", item: items[0] });
      continue;
    }
    const parts = Math.ceil(items.length / RING_MAX);
    for (let p = 0; p < parts; p++) {
      const chunk = items.slice(p * RING_MAX, (p + 1) * RING_MAX);
      out.push({
        kind: "group",
        id: parts > 1 ? `${g.id}#${p}` : g.id,
        label: parts > 1 ? `${g.label} ${p + 1}/${parts}` : g.label,
        icon: g.icon,
        items: chunk,
      });
    }
  }
  return out;
}
