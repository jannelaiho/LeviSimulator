import { stripEmoji } from "./theme";
import { confirmsHighlight, FLAT_MAX, layoutWheel, stepDir, type WheelGroup, type WheelNode } from "./wheelKeys";

export { stepSlot } from "./wheelKeys";

export const LABEL_MAX = 22;

export function shortLabel(label: string, max = LABEL_MAX): string {
  let s = stripEmoji(label).trim();
  if (s.length <= max) return s;
  s = s.replace(/\s*\([^)]*\)/g, "").trim();
  for (const sep of [": ", ", ", " & ", " with ", " + ", " · ", " — ", " - "]) {
    if (s.length <= max) break;
    const i = s.indexOf(sep);
    if (i > 0) s = sep === ": " ? s.slice(i + 2) : s.slice(0, i);
  }
  s = s.trim();
  if (s.length <= max) return s.charAt(0).toUpperCase() + s.slice(1);
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[\s,.:;&+-]+$/, "")}…`;
}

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

export type ChoiceKey = { a: "pick"; i: number } | { a: "step"; d: 1 | -1 } | { a: "commit" } | { a: "back" } | { a: "leave" } | { a: "none" };

export const refusal = (c: { price?: number; sub?: string }, money: number): string =>
  c.price !== undefined && c.price > money ? `You need €${c.price}` : (c.sub ?? "");

export function choiceKey(code: string, o: { highlighted: boolean; keyHighlighted: boolean; canBack: boolean; slots: number }): ChoiceKey {
  const d = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (d) {
    const i = (Number(d[1]) + 9) % 10;
    return i < o.slots ? { a: "pick", i } : { a: "none" };
  }
  const step = stepDir(code);
  if (step) return { a: "step", d: step };
  switch (code) {
    case "Enter":
    case "NumpadEnter":
      return confirmsHighlight(code, o) ? { a: "commit" } : { a: "none" };
    case "KeyE":
      // a mouse resting on a slot must not buy it when you press E to leave
      return confirmsHighlight(code, o) ? { a: "commit" } : { a: "leave" };
    case "Escape":
      return o.canBack ? { a: "back" } : { a: "leave" };
    case "Backspace":
      return o.canBack ? { a: "back" } : { a: "none" };
  }
  return { a: "none" };
}

const MIN_LABEL_PX = 10.5;

/** The font size at which the widest word of a label fits its slot; 0 when it fits already. */
export function fitFont(size: number, wordW: number, slotW: number): number {
  if (!slotW || wordW <= slotW) return 0;
  return Math.max(MIN_LABEL_PX, Math.floor((size * slotW * 2) / wordW) / 2);
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const LETTERS = 0.6;

/** How far out the farthest (`far`) or nearest letter of a text lies in the oval that takes up the shares `sw` and `sh` of the wheel: 1 is its edge. */
function reach(t: Box, wheel: Box, sw: number, sh: number, far: boolean): number {
  const a = t.left - wheel.left - wheel.width / 2;
  const b = a + t.width;
  const mid = Math.abs(t.top + t.height / 2 - wheel.top - wheel.height / 2);
  const half = (t.height / 2) * LETTERS;
  const x = far ? Math.max(Math.abs(a), Math.abs(b)) : a < 0 && b > 0 ? 0 : Math.min(Math.abs(a), Math.abs(b));
  const y = far ? mid + half : Math.max(0, mid - half);
  return Math.hypot((2 * x) / (wheel.width * sw), (2 * y) / (wheel.height * sh));
}

export const insideOval = (texts: readonly Box[], wheel: Box, sw: number, sh: number): boolean => texts.every((t) => reach(t, wheel, sw, sh, true) <= 1);
export const meetsOval = (texts: readonly Box[], wheel: Box, sw: number, sh: number): boolean => texts.some((t) => reach(t, wheel, sw, sh, false) < 1);
