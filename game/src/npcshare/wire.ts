/**
 * The "l" / "L" entries (src/net/protocol.ts validNpcEntries): an NPC's look to ints and back, and the flags that
 * draw a fighting villager with the remote-player poses (src/combat/remotePose.ts).
 */
import * as THREE from "three";
import { MOVES, MOVE_BY_CODE, STANCE, moveBits, type MoveId } from "../combat/moves";
import type { FightState } from "../npc/common";
import type { Look } from "../npc/rig";
import { F, NPC_LOOK_LEN } from "../net/protocol";

const hex = (c: THREE.Color | undefined): number => (c ? c.getHex() : -1);
const k1000 = (v: number | undefined): number => Math.max(0, Math.min(0xffffff, Math.round((v ?? 0) * 1000)));

/** NPC_LOOK_LEN ints (each -1..0xffffff) */
export function lookToWire(l: Look, out: number[]): void {
  out.push(
    hex(l.jacket),
    hex(l.pants),
    hex(l.hat),
    hex(l.glove),
    hex(l.boot),
    hex(l.scarf),
    hex(l.skin),
    hex(l.gear),
    hex(l.accent),
    hex(l.hair),
    l.hatType | (l.bare ? 4 : 0) | (l.hatless ? 8 : 0) | (l.knit ? 16 : 0),
    k1000(l.scale),
    k1000(l.bulk),
    (l.feat ?? 0) & 0xffffff,
    Math.max(0, Math.min(0xffffff, l.mouth ?? 0)),
    k1000(l.stoop),
    k1000(l.limb),
    Math.round(Math.max(0, Math.min(1, l.seed ?? 0)) * 65535),
  );
}

const col = (n: number): THREE.Color => new THREE.Color(Math.max(0, n));
const opt = (n: number): THREE.Color | undefined => (n < 0 ? undefined : col(n));

/** The look in an entry's tail (from index `at`), or null when the entry carries none. */
export function lookFromWire(e: readonly number[], at: number): Look | null {
  if (e.length < at + NPC_LOOK_LEN) return null;
  const b = e[at + 10];
  const l: Look = {
    jacket: col(e[at]),
    pants: col(e[at + 1]),
    hat: col(e[at + 2]),
    glove: col(e[at + 3]),
    boot: col(e[at + 4]),
    scarf: col(e[at + 5]),
    skin: col(e[at + 6]),
    gear: col(e[at + 7]),
    accent: opt(e[at + 8]),
    hair: opt(e[at + 9]),
    hatType: Math.min(2, Math.max(0, b & 3)) as 0 | 1 | 2,
    scale: Math.max(0.4, Math.min(1.4, e[at + 11] / 1000)),
    bulk: Math.max(0.6, Math.min(1.6, e[at + 12] / 1000)),
    feat: e[at + 13],
    mouth: e[at + 14],
    stoop: Math.min(1, e[at + 15] / 1000),
    limb: Math.max(0.5, Math.min(1.5, e[at + 16] / 1000)),
    seed: e[at + 17] / 65535,
  };
  if (b & 4) l.bare = true;
  if (b & 8) l.hatless = true;
  if (b & 16) l.knit = true;
  return l;
}

const SWING = { punch: F.swingA, haymaker: F.swingB, shove: F.swingA | F.swingB } as const;

/** WireState flags for a villager in a fight: knocked down, the move it is throwing, its guard or a stagger. */
export function fightFlags(f: FightState | null | undefined): number {
  if (!f) return 0;
  if (f.mode === "down" || f.mode === "air") return F.down;
  const mv = f.nmove as MoveId | null | undefined;
  if (mv && (f.mt ?? -1) >= 0) {
    const code = MOVE_BY_CODE.indexOf(mv);
    return SWING[MOVES[mv].base] | (code > 0 ? moveBits(code, false) : 0);
  }
  if (f.mode === "stagger") return moveBits(STANCE.groggy, false);
  if (f.mode === "angry" && (f.guard ?? 0) > 0) return moveBits(STANCE.guard, false);
  return 0;
}
