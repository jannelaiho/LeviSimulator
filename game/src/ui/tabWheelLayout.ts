/**
 * The decisions behind the tabbed wheel (src/player/tabWheel.ts): equipment and emotes as two tabs of one wheel, and
 * the equipment folded into stacks, so similar things share one slot. No DOM: tests/tabwheel-unit.mjs runs it in
 * Node. It does not decide what a slot does; the wheel's owner does.
 */
import { confirmsHighlight, keyIndex, stepDir } from "./wheelKeys";

export type WheelTab = "gear" | "emotes";

/** a finger moving this far sideways, px (and mostly sideways), is a swipe: across a stack the next thing, across the hub the other tab */
export const SWIPE_PX = 26;

export function otherTab(t: WheelTab): WheelTab {
  return t === "gear" ? "emotes" : "gear";
}

/** Whether a press that moved (dx, dy) px before it lifted is a sideways swipe. */
export function isSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5;
}

/** below this speed, m/s, someone on foot is standing still */
const STILL_MPS = 0.5;

/**
 * Whether a quick tap of the opening key may leave the wheel open: only standing still on foot. The open wheel
 * takes the movement keys, so skiing, riding a lift, driving or walking along it closes on release as a hold does.
 */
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

/**
 * Whether a press that began on a stacked slot and moved before it lifted is swallowed (nothing used): only when it
 * lifts on that same stack. A slide onto another slot chooses that slot.
 */
export function swallowsDrag(o: { from: number; to: number; stacked: boolean; swipe: boolean; moved: number }): boolean {
  return o.stacked && !o.swipe && o.moved > SWIPE_PX && o.to === o.from;
}

/** The tab a key opens the closed wheel on: Y Emotes, I and Shift+Tab Gear, plain Tab the tab used last. null = no wheel key. */
export function openTab(code: string, shift: boolean, last: WheelTab | null): WheelTab | null {
  if (code === "KeyY") return "emotes";
  if (code === "KeyI") return "gear";
  if (code === "Tab") return shift ? "gear" : last;
  return null;
}

/**
 * A key on the open wheel that changes the tab: the tab to show, or null. Y shows Emotes and I Gear; Tab and Q show
 * the other one; the key that opened the wheel, pressed again after it was let go (a second tap), shows the other
 * one too. A held key's auto-repeat changes nothing.
 */
export function tabFor(code: string, o: { tab: WheelTab; openKey: string; held: boolean; repeat: boolean }): WheelTab | null {
  if (o.repeat) return null;
  if (code === "KeyQ") return otherTab(o.tab);
  if (code !== "KeyY" && code !== "KeyI" && code !== "Tab") return null;
  if (code === o.openKey) return o.held ? null : otherTab(o.tab);
  return code === "KeyY" ? "emotes" : code === "KeyI" ? "gear" : otherTab(o.tab);
}

/** The stacks of the Gear tab, in slot order (clockwise from the top). Keys 1–8 follow this order. */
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
/** the family of each fixed equipment slot (src/player/wheels.ts equipSlots: drink, cig, weapon, free, phone, butt, skisDown, skis, skisAway) */
const FIXED_FAMILY: readonly GearFamily[] = ["drink", "smoke", "weapon", "free", "phone", "slide", "skis", "skis", "skis"];
/** in a stack the fixed skis slots come in this order: on / off first, then down, then away */
const FIXED_RANK = [0, 0, 0, 0, 0, 0, 1, 0, 2];

/** What a stack needs to know of one thing: its family, a key that stays the same while its label changes, whether it can be used. */
export interface StackMember {
  fam: GearFamily;
  /** "f2", "gun:rifle", "thermos"…: what is remembered as the last one chosen */
  key: string;
  disabled?: boolean;
  /** an owned inventory thing that stays reachable even while greyed */
  showWhenDisabled?: boolean;
  /** order inside the stack (lower first) */
  rank: number;
}

export interface Stack {
  fam: GearFamily;
  /** indices into the members list: the usable ones, or the first one greyed when none is */
  members: number[];
  /** which of members is shown */
  at: number;
}

/** What a pocket thing (or another extra) is, from its wheel label: its family and a key that survives a relabel. */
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

/** A fixed equipment slot's family, key and order. */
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

/** The member shown after d steps through a stack (wrapping). */
export function cycleAt(st: Stack, d: number): number {
  const n = st.members.length;
  return n ? (((st.at + d) % n) + n) % n : 0;
}

/** What a key does on an open tabbed wheel. */
export type TabKey =
  | { a: "pick"; i: number }
  | { a: "highlight"; i: number }
  | { a: "cycle"; d: 1 | -1 }
  | { a: "step"; d: 1 | -1 }
  | { a: "commit" }
  | { a: "none" };

/**
 * Keys on the tab shown (the tab keys Y / I / Tab and Esc are the caller's):
 *   digit        a plain slot: choose it at once. A stack: highlight it; the same digit again shows the next thing in it
 *   ← → A D      step to the next usable slot round the ring
 *   ↑ ↓ W S      on a highlighted stack: the previous / next thing in it; elsewhere a step, as on the two wheels
 *   Enter / E    choose the highlight (E only one made with keys)
 * So every thing in every stack is reached by keys alone: its slot's digit, then the digit again (or ↑ ↓) until it shows.
 */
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
