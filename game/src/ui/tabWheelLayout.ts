/**
 * The decisions behind the tabbed wheel (src/player/tabWheel.ts): equipment and emotes as two tabs of one wheel, and
 * the equipment folded into stacks, so similar things share one slot. No DOM: tests/tabwheel-unit.mjs runs it in
 * Node. It does not decide what a slot does; the wheel's owner does.
 */
import { confirmsHighlight, keyIndex, stepDir } from "./wheelKeys";

export type WheelTab = "gear" | "emotes";

export const SWIPE_PX = 26;

export function otherTab(t: WheelTab): WheelTab {
  return t === "gear" ? "emotes" : "gear";
}

export function isSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5;
}

const STILL_MPS = 0.5;

export function tapKeepsOpen(p: { mode: string; speed: number }): boolean {
  return (p.mode === "walk" || p.mode === "inside") && Math.abs(p.speed) < STILL_MPS;
}

/**
 * Whether a wheel that a tap left open must close now: once the player moves after all (a reindeer, a conga, a
 * slope, a shove), as the open wheel holds the movement keys. A held key or a wheel opened by touch stays.
 */
export function movedOffTap(o: { held: boolean; key: string; player: { mode: string; speed: number } }): boolean {
  return !o.held && o.key !== "" && !tapKeepsOpen(o.player);
}

export function swallowsDrag(o: { from: number; to: number; stacked: boolean; swipe: boolean; moved: number }): boolean {
  return o.stacked && !o.swipe && o.moved > SWIPE_PX && o.to === o.from;
}

export function openTab(code: string, shift: boolean, last: WheelTab | null): WheelTab | null {
  if (code === "KeyY") return "emotes";
  if (code === "KeyI") return "gear";
  if (code === "Tab") return shift ? "gear" : last;
  return null;
}

export function tabFor(code: string, o: { tab: WheelTab; openKey: string; held: boolean; repeat: boolean }): WheelTab | null {
  if (o.repeat) return null;
  if (code === "KeyQ") return otherTab(o.tab);
  if (code !== "KeyY" && code !== "KeyI" && code !== "Tab") return null;
  if (code === o.openKey) return o.held ? null : otherTab(o.tab);
  return code === "KeyY" ? "emotes" : code === "KeyI" ? "gear" : otherTab(o.tab);
}

export const GEAR_FAMILIES = ["drink", "smoke", "weapon", "free", "phone", "slide", "skis", "pockets"] as const;
export type GearFamily = (typeof GEAR_FAMILIES)[number];
export const FAMILY_NAME: Record<GearFamily, string> = {
  drink: "Food & drink",
  smoke: "Smokes",
  weapon: "In hand",
  free: "Hands free",
  phone: "Phone",
  slide: "Slide",
  skis: "Skis",
  pockets: "Pockets",
};
/** only the last stack may vanish when empty, so the keys of the others never move */
const COLLAPSES: ReadonlySet<GearFamily> = new Set(["pockets"]);
const FIXED_FAMILY: readonly GearFamily[] = ["drink", "smoke", "weapon", "free", "phone", "slide", "skis", "skis", "skis"];
const FIXED_RANK = [0, 0, 0, 0, 0, 0, 1, 0, 2];

export interface StackMember {
  fam: GearFamily;
  key: string;
  disabled?: boolean;
  showWhenDisabled?: boolean;
  rank: number;
}

export interface Stack {
  fam: GearFamily;
  members: number[];
  at: number;
}

export function extraMember(label: string, group?: string): { fam: GearFamily; key: string } {
  const l = label.toLowerCase();
  if (/firecracker/.test(l)) return { fam: "weapon", key: "firecracker" };
  if (/rocket/.test(l)) return { fam: "weapon", key: "rocket" };
  for (const k of ["thermos", "sausage", "pulla"]) if (l.includes(k)) return { fam: "drink", key: k };
  if (/sled/.test(l)) return { fam: "slide", key: "sled" };
  if (/skis/.test(l)) return { fam: "skis", key: "stolen" };
  if (group === "food") return { fam: "drink", key: l };
  for (const k of ["headlamp", "binocular", "wallet", "pass", "warmer"]) if (l.includes(k)) return { fam: "pockets", key: k };
  return { fam: "pockets", key: l };
}

export function fixedMember(i: number): { fam: GearFamily; key: string; rank: number } {
  return { fam: FIXED_FAMILY[i] ?? "pockets", key: `f${i}`, rank: FIXED_RANK[i] ?? 0 };
}

/**
 * Fold the members into stacks in GEAR_FAMILIES order. A stack holds the members that can be used now; with none, the
 * first one, greyed (it says why: "No weapon"). A family with no members at all is left out only if it collapses (the
 * pockets, last), so the keys of the others stay put. The member shown is the one chosen last (`last`: family → key),
 * else the first.
 */
export function stackGear(members: readonly StackMember[], last: ReadonlyMap<string, string>): Stack[] {
  const out: Stack[] = [];
  for (const fam of GEAR_FAMILIES) {
    const all: number[] = [];
    for (let i = 0; i < members.length; i++) if (members[i].fam === fam) all.push(i);
    if (!all.length) {
      if (COLLAPSES.has(fam)) continue;
      out.push({ fam, members: [], at: 0 });
      continue;
    }
    all.sort((a, b) => members[a].rank - members[b].rank || a - b);
    const shown = all.filter((i) => !members[i].disabled || members[i].showWhenDisabled);
    const list = shown.length ? shown : [all[0]];
    const want = last.get(fam);
    const at = want === undefined ? 0 : list.findIndex((i) => members[i].key === want);
    out.push({ fam, members: list, at: Math.max(0, at) });
  }
  return out;
}

export function cycleAt(st: Stack, d: number): number {
  const n = st.members.length;
  return n ? (((st.at + d) % n) + n) % n : 0;
}

export type TabKey =
  | { a: "pick"; i: number }
  | { a: "highlight"; i: number }
  | { a: "cycle"; d: 1 | -1 }
  | { a: "step"; d: 1 | -1 }
  | { a: "commit" }
  | { a: "none" };

export function tabKey(
  code: string,
  o: { slots: number; sel: number; stacked: (i: number) => boolean; off: (i: number) => boolean; keyHighlighted: boolean },
): TabKey {
  const i = keyIndex(code);
  if (i >= 0) {
    if (i >= o.slots || o.off(i)) return { a: "none" };
    if (!o.stacked(i)) return { a: "pick", i };
    return o.sel === i ? { a: "cycle", d: 1 } : { a: "highlight", i };
  }
  const d = stepDir(code);
  if (d) {
    const vertical = code === "ArrowUp" || code === "ArrowDown" || code === "KeyW" || code === "KeyS";
    return vertical && o.sel >= 0 && o.stacked(o.sel) ? { a: "cycle", d } : { a: "step", d };
  }
  if (confirmsHighlight(code, { highlighted: o.sel >= 0, keyHighlighted: o.keyHighlighted })) return { a: "commit" };
  return { a: "none" };
}
