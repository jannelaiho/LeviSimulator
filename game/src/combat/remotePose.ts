/**
 * (fight2) Other players' fight poses from their wire flags: the swing bits (13-14) give the legacy kind, the
 * move / stance code (src/combat/moves.ts moveBits) the detail. A swing is animated from the moment this client
 * first saw it (the flags carry no clock), so the wind-up plays in full on every screen. Also records when each
 * remote's swing was first seen: src/player/brawl.ts lines the impact up with it (PvP fairness under lag).
 */
import type { Pose } from "../npc/rig";
import { DEFAULT_MOVE, MOVE_BY_CODE, MOVES, STANCE, moveCode, type BaseKind, type MoveId } from "./moves";
import { dodgePose, groggyPose, guardArms, movePose } from "./poses";

const KINDS: (BaseKind | null)[] = [null, "punch", "haymaker", "shove"];

interface Seen {
  /** the swing signature last seen (kind*8 + code), the local clock (s) it was first seen and the wall clock (ms) */
  sig: number;
  t0: number;
  wall: number;
  move: MoveId | null;
}
const seen = new Map<number, Seen>();

/** What a remote player is doing in a fight right now (null = nothing), from its flags. */
export function remoteMove(flags: number, inside: boolean): { move: MoveId | null; stance: number } {
  const sw = (flags & 8192 ? 1 : 0) | (flags & 16384 ? 2 : 0);
  const code = moveCode(flags, inside);
  if (!sw) return { move: null, stance: code };
  const kind = KINDS[sw]!;
  const m = MOVE_BY_CODE[code];
  return { move: m && MOVES[m].base === kind ? m : DEFAULT_MOVE[kind], stance: 0 };
}

/** Called every frame per remote (remotes.ts / interiors): updates the "first seen" clock. */
export function trackRemote(id: number, flags: number, inside: boolean, time: number): Seen | null {
  const sw = (flags & 8192 ? 1 : 0) | (flags & 16384 ? 2 : 0);
  if (flags & 32768 || !sw) {
    seen.delete(id);
    return null;
  }
  const code = moveCode(flags, inside);
  const sig = sw * 8 + code;
  let e = seen.get(id);
  if (!e || e.sig !== sig) {
    // the move code may arrive one state after the swing bits: same swing, just more detail
    const sameSwing = e && (e.sig >> 3) === sw && (e.sig & 7) === 0 && time - e.t0 < 0.25;
    const m = remoteMove(flags, inside).move;
    if (sameSwing && e) {
      e.sig = sig;
      e.move = m;
    } else {
      e = { sig, t0: time, wall: Date.now(), move: m };
      seen.set(id, e);
    }
  }
  return e;
}

/** Wall-clock ms when this client first saw remote `id`'s current swing, and the move (null = no swing showing). */
export function remoteSwingSeen(id: number): { wall: number; move: MoveId | null } | null {
  const e = seen.get(id);
  return e ? { wall: e.wall, move: e.move } : null;
}

/** Pose overlay for a remote fighter; returns a smoothing rate, or null when it isn't fighting. */
export function remoteFightPose(id: number, flags: number, tp: Pose, time: number, inside = false): number | null {
  if (flags & 32768) return null;
  const e = trackRemote(id, flags, inside, time);
  if (e && e.move) return movePose(tp, e.move, Math.max(0, time - e.t0));
  const st = moveCode(flags, inside);
  const sw = (flags & 8192 ? 1 : 0) | (flags & 16384 ? 2 : 0);
  if (sw) return null;
  if (st === STANCE.guard) {
    guardArms(tp, 1);
    return 18;
  }
  if (st === STANCE.dodge) {
    dodgePose(tp, 1, 0);
    return 22;
  }
  if (st === STANCE.groggy) {
    groggyPose(tp, 1, time);
    return 8;
  }
  return null;
}
