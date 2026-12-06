/**
 * Sled-to-sled bumps on the quest relay. Pure TS (no DOM / three.js): the Worker (worker/room.ts) imports the
 * server check, the client (src/sledhill/index.ts) the receiver check, so both apply the same rule.
 *
 * Each client bounces its own sled off where it sees the other one, and a remote position arrives 10 times a second,
 * so the one sitting still often never sees the contact. The player who bounced tells the other one:
 *
 *   ["q", "mark", "sled", [to, dvxCm, dvzCm]]   I bounced off player `to`'s sled; their half of it is (dvx, dvz) cm/s
 *
 * No new message tag and PROTO stays 1. An old client ignores the unknown quest id. An old server relays it like
 * any quest message without the checks below, so the receiver check alone has to keep a stranger from pushing you.
 */
import { F, MODES, wireToYaw, type QuestData, type WireState } from "../net/protocol";
import { sledFromWire } from "./wire";

export const SLED_QID = "sled";
/** sled radius by kind (toboggan, tube), metres */
export const SLED_R = [0.45, 0.62] as const;
/** the largest push a bump can give, m/s */
export const BUMP_MAX = 12;
/** server: the target within this of the sender in their last states (cm); states come about 10 times a second */
export const BUMP_RANGE_CM = 500;
/** the longest render delay a client draws another player with (s); see INTERP_MS and the jitter buffer in net/remotes.ts */
export const BUMP_DELAY_MAX_S = 0.7;
/** server: at most one bump from a sender this often (ms) */
export const BUMP_GAP_MS = 250;
/** server: how far ahead (s of its speed) the sender may really be past its last state, for the push direction */
export const BUMP_AHEAD_S = 0.2;
/** receiver: on top of the two radii, how far apart the sender's drawn sled may be (m) */
export const BUMP_LAG_M = 2.5;
/** the most added for one fast sled drawn late (m): 12 m/s at half a second */
export const BUMP_LEAD_MAX_M = 6;
/** receiver: the most added for both sleds drawn late together (m): two at 12 m/s with a third of a second each way */
export const BUMP_LEADS_MAX_M = 8;

const SKI = MODES.indexOf("ski");
const int = (d: QuestData, i: number, lo: number, hi: number) => typeof d[i] === "number" && Number.isInteger(d[i]) && (d[i] as number) >= lo && (d[i] as number) <= hi;

/** Riding a sled of one's own (not carrying it, not sitting behind someone), outdoors. */
export function onSled(mode: number | string, flags: number, vcol: number, interior: string): boolean {
  if ((mode !== SKI && mode !== "ski") || interior || !(flags & F.seated)) return false;
  const w = sledFromWire(vcol);
  return !!w && !w.carry && !w.passenger;
}

/**
 * A bounce pushes the one hit away from the one who hit them: the push (jx, jz) points away from the sender at (sx, sz),
 * or from where the sender is `ahead` further along its heading `yaw` (it is seen late). Closer than `near` nobody can
 * tell the direction. Lenient on purpose: it only stops a rider alongside shoving someone towards them or uphill.
 */
export function pushedAway(px: number, pz: number, sx: number, sz: number, yaw: number, ahead: number, near: number, jx: number, jz: number): boolean {
  if (Math.hypot(px - sx, pz - sz) < near || (px - sx) * jx + (pz - sz) * jz > 0) return true;
  const ex = sx - Math.sin(yaw) * ahead, ez = sz - Math.cos(yaw) * ahead;
  return (px - ex) * jx + (pz - ez) * jz > 0;
}

/** Server check of a "sled" quest message: both on sleds, next to each other, a bounded push, not too often. */
export function validSledBump(op: string, d: QuestData, sender: number, s: WireState | null, t: WireState | null, sinceMs: number): boolean {
  if (op !== "mark" || d.length !== 3 || !int(d, 0, 1, 1e7) || d[0] === sender) return false;
  const lim = BUMP_MAX * 100;
  if (!int(d, 1, -lim, lim) || !int(d, 2, -lim, lim) || Math.hypot(d[1] as number, d[2] as number) > lim) return false;
  if (sinceMs < BUMP_GAP_MS || !s || !t) return false;
  if (!onSled(s[4], s[7], s[10], s[11]) || !onSled(t[4], t[7], t[10], t[11])) return false;
  // the sender bounced off a late copy of the target, drawn up to BUMP_DELAY_MAX_S behind where its last state puts it
  const lead = Math.min(BUMP_LEAD_MAX_M * 100, Math.abs(t[5]) * BUMP_DELAY_MAX_S);
  if (Math.hypot(s[0] - t[0], s[2] - t[2]) > BUMP_RANGE_CM + lead) return false;
  return pushedAway(t[0], t[2], s[0], s[2], wireToYaw(s[3]), s[5] * BUMP_AHEAD_S, 30, d[1] as number, d[2] as number);
}

/**
 * Receiver check: the push (metres per second) to take from a bump the sender reported, or null when their sled as we
 * see it is not riding right next to ours. The push is clamped to BUMP_MAX.
 *
 * Both sleds are seen late. The sender is drawn `delayMs` behind (the render delay, 110 to 700 ms), so a fast one is
 * shown that much further back along its track than where it hit us. And it hit a copy of us drawn late on its screen,
 * behind where we are now by our speed `mySpeed` times its delay for us, which we take to be about ours for it. The
 * range grows by both, up to BUMP_LEAD_MAX_M each and BUMP_LEADS_MAX_M together.
 * The push must point away from the sender (pushedAway).
 */
export function bumpPush(
  from: { mode: string; flags: number; vcol: number; interior: string; x: number; z: number; yaw: number; speed: number } | null,
  delayMs: number,
  px: number,
  pz: number,
  mySpeed: number,
  myKind: 0 | 1,
  dvxCm: unknown,
  dvzCm: unknown,
): { dvx: number; dvz: number } | null {
  if (!from || typeof dvxCm !== "number" || typeof dvzCm !== "number" || !Number.isFinite(dvxCm) || !Number.isFinite(dvzCm)) return null;
  if (!onSled(from.mode, from.flags, from.vcol, from.interior)) return null;
  const w = sledFromWire(from.vcol)!;
  const d = Math.max(0, delayMs) / 1000;
  const lead = Math.min(BUMP_LEADS_MAX_M, Math.min(BUMP_LEAD_MAX_M, Math.abs(from.speed) * d) + Math.min(BUMP_LEAD_MAX_M, Math.abs(mySpeed) * d)) || 0;
  if (Math.hypot(from.x - px, from.z - pz) > SLED_R[myKind] + SLED_R[w.kind] + BUMP_LAG_M + lead) return null;
  if (!pushedAway(px, pz, from.x, from.z, from.yaw, lead, 0.3, dvxCm, dvzCm)) return null;
  const dvx = dvxCm / 100, dvz = dvzCm / 100, v = Math.hypot(dvx, dvz);
  const k = v > BUMP_MAX ? BUMP_MAX / v : 1;
  return { dvx: dvx * k, dvz: dvz * k };
}
