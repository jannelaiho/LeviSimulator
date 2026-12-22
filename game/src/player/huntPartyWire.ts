import type { WireState } from "../net/protocol";

export const PARTY_QID = "huntparty";
export const GAME_KINDS = ["moose", "bear"] as const;
export type GameKind = (typeof GAME_KINDS)[number];
export const NEWS = { moose: 0, small: 1 } as const;
export const DOWN = { calf: 1, young: 2, defence: 4 } as const;
/** centimetres: how far from its sender the room lets an animal be */
const RANGE_CM = 40_000;
const FAR = 1e7;
export const MAX_DMG = 5000;

type Range = readonly [lo: number, hi: number];
const ID: Range = [1, FAR - 1];
const ID_OR_NONE: Range = [0, FAR - 1];
const POS: Range = [-FAR, FAR];
const UNIT: Range = [-100, 100];

/**
 * A hunting party several players walk in, on the quest relay. The leader is the player whose game runs the hunters.
 *   join   [leader, permit]                               I walk with the party you lead, or would like to (permit 1: I may shoot a moose); repeated while I do
 *   roster [member, drive]                                leader, answering a join: you are in (drive 1: the party's moose is still to come); not leading, it answers leave
 *   leave  [leader]                                       I am out of that party; from the leader itself: the party is over
 *   prog   [NEWS, x, z]                                   leader: the dog has found something (cm)
 *   pass   [owner, slot, kind, dmg, fx, fz, party]        I shot your animal (npcshare slot, GAME_KINDS, hundredths; party: the one I may shoot it for, else 0)
 *   done   [shooter, party, kind, x, z, kg, DOWN flags]   the animal I run is dead (cm, tenths of a kg)
 * Older servers relay all of it unchecked; older clients ignore it, so nobody answers a join.
 */
const SHAPES: Readonly<Record<string, readonly Range[]>> = {
  join: [ID, [0, 1]],
  roster: [ID, [0, 1]],
  leave: [ID],
  prog: [[0, 1], POS, POS],
  pass: [ID, [0, 255], [0, GAME_KINDS.length - 1], [1, MAX_DMG], UNIT, UNIT, ID_OR_NONE],
  done: [ID, ID_OR_NONE, [0, GAME_KINDS.length - 1], POS, POS, [0, 20_000], [0, 7]],
};

export function validParty(op: string, d: readonly unknown[]): d is number[] {
  const shape = Object.hasOwn(SHAPES, op) ? SHAPES[op] : null;
  if (!shape || d.length !== shape.length) return false;
  return shape.every(([lo, hi], i) => Number.isInteger(d[i]) && (d[i] as number) >= lo && (d[i] as number) <= hi);
}

export function partyAllowed(op: string, d: readonly unknown[], sender: number, s: WireState | null): boolean {
  if (!s || !validParty(op, d)) return false;
  if (op === "leave" || op === "roster") return true;
  // its runner may have stepped inside while a friend's bullet was on its way
  if (s[11]) return op === "done";
  if (op === "join" || op === "pass") return d[0] !== sender;
  const at = op === "done" ? 3 : 1;
  return Math.hypot(d[at] - s[0], d[at + 1] - s[2]) <= RANGE_CM;
}
