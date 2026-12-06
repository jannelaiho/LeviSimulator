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
/** the longest stretch of its track a sled drawn late can lie behind where it is (m): 12 m/s at half a second */
export const BUMP_LEAD_MAX_M = 6;

const SKI = MODES.indexOf("ski");
const int = (d: QuestData, i: number, lo: number, hi: number) =>
  typeof d[i] === "number" && Number.isInteger(d[i]) && (d[i] as number) >= lo && (d[i] as number) <= hi;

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
  const ex = sx - Math.sin(yaw) * ahead,
    ez = sz - Math.cos(yaw) * ahead;
  return (px - ex) * jx + (pz - ez) * jz > 0;
}

/** closest points found by segGap: [ax, az, bx, bz] */
export const SEG = [0, 0, 0, 0];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/**
 * Distance between segments a0-a1 and b0-b1 on the ground, with the closest points left in SEG (Ericson, Real-Time
 * Collision Detection 5.1.9). A segment may be a single point.
 */
export function segGap(a0x: number, a0z: number, a1x: number, a1z: number, b0x: number, b0z: number, b1x: number, b1z: number): number {
  const d1x = a1x - a0x,
    d1z = a1z - a0z,
    d2x = b1x - b0x,
    d2z = b1z - b0z,
    rx = a0x - b0x,
    rz = a0z - b0z;
  const a = d1x * d1x + d1z * d1z,
    e = d2x * d2x + d2z * d2z,
    f = d2x * rx + d2z * rz;
  let u = 0,
    v = 0;
  if (a > 1e-12 || e > 1e-12) {
    if (a <= 1e-12) v = clamp01(f / e);
    else {
      const c = d1x * rx + d1z * rz;
      if (e <= 1e-12) u = clamp01(-c / a);
      else {
        const b = d1x * d2x + d1z * d2z,
          den = a * e - b * b;
        u = den > 1e-12 ? clamp01((b * f - c * e) / den) : 0;
        v = (b * u + f) / e;
        if (v < 0) (v = 0), (u = clamp01(-c / a));
        else if (v > 1) (v = 1), (u = clamp01((b - c) / a));
      }
    }
  }
  SEG[0] = a0x + d1x * u;
  SEG[1] = a0z + d1z * u;
  SEG[2] = b0x + d2x * v;
  SEG[3] = b0z + d2z * v;
  return Math.hypot(SEG[0] - SEG[2], SEG[1] - SEG[3]);
}

/** the way a sled goes, as a unit vector, written by travelDir: [x, z] */
export const DIR = [0, 0];
/**
 * Which way a sled travels, into DIR: along its last move (mx, mz) when that is at least `min` long, else along its
 * heading `yaw`. The heading alone is not enough: a toboggan sliding backwards keeps pointing up the hill, and the
 * speed on the wire has no sign.
 */
export function travelDir(mx: number, mz: number, min: number, yaw: number): void {
  const l = Math.hypot(mx, mz);
  if (l >= min && l > 0) {
    DIR[0] = mx / l;
    DIR[1] = mz / l;
  } else {
    DIR[0] = -Math.sin(yaw);
    DIR[1] = -Math.cos(yaw);
  }
}
/** server: a move between two states at least this long (cm) tells which way a sled is going */
export const MOVE_MIN_CM = 20;
/** receiver: a drawn velocity at least this fast (m/s) tells which way a sled is going */
export const VEL_MIN = 0.5;

/**
 * Server check of a "sled" quest message: both on sleds, next to each other, a bounded push, not too often. (sMx, sMz)
 * and (tMx, tMz) are the sender's and the target's last moves between two of their states (cm), 0 when not known.
 */
export function validSledBump(
  op: string,
  d: QuestData,
  sender: number,
  s: WireState | null,
  t: WireState | null,
  sinceMs: number,
  sMx = 0,
  sMz = 0,
  tMx = 0,
  tMz = 0,
): boolean {
  if (op !== "mark" || d.length !== 3 || !int(d, 0, 1, 1e7) || d[0] === sender) return false;
  const lim = BUMP_MAX * 100;
  if (!int(d, 1, -lim, lim) || !int(d, 2, -lim, lim) || Math.hypot(d[1] as number, d[2] as number) > lim) return false;
  if (sinceMs < BUMP_GAP_MS || !s || !t) return false;
  if (!onSled(s[4], s[7], s[10], s[11]) || !onSled(t[4], t[7], t[10], t[11])) return false;
  // The sender bounced off a late copy of the target, drawn up to BUMP_DELAY_MAX_S behind where its last state puts
  // it: somewhere on the stretch of track just behind the target, the way it came, not anywhere around it.
  const back = Math.min(BUMP_LEAD_MAX_M * 100, Math.abs(t[5]) * BUMP_DELAY_MAX_S);
  travelDir(tMx, tMz, MOVE_MIN_CM, wireToYaw(t[3]));
  const gap = segGap(s[0], s[2], s[0], s[2], t[0], t[2], t[0] - DIR[0] * back, t[2] - DIR[1] * back);
  if (gap > BUMP_RANGE_CM) return false;
  travelDir(sMx, sMz, MOVE_MIN_CM, wireToYaw(s[3]));
  return pushedAway(SEG[2], SEG[3], s[0], s[2], Math.atan2(-DIR[0], -DIR[1]), s[5] * BUMP_AHEAD_S, 30, d[1] as number, d[2] as number);
}

/**
 * Receiver check: the push (metres per second) to take from a bump the sender reported, or null when their sled as we
 * see it is not riding right next to ours. The push is clamped to BUMP_MAX.
 *
 * Both sleds are seen late, each only along its own track. The sender is drawn `delayMs` behind (the render delay,
 * 110 to 700 ms), so it really is somewhere on the stretch ahead of where it is drawn, the way it is going: along
 * its drawn velocity (fromVx, fromVz) when that is clear, else its heading (travelDir). And it hit a
 * copy of us drawn late on its screen, somewhere on the stretch behind us along our velocity (myVx, myVz), by its delay
 * for us, which we take to be about ours for it. Each stretch is at most BUMP_LEAD_MAX_M. The two stretches must come
 * within both radii + BUMP_LAG_M, and the push must point away from the sender's end of the closest pair of points.
 */
export function bumpPush(
  from: { mode: string; flags: number; vcol: number; interior: string; x: number; z: number; yaw: number; speed: number } | null,
  fromVx: number,
  fromVz: number,
  delayMs: number,
  px: number,
  pz: number,
  myVx: number,
  myVz: number,
  myKind: 0 | 1,
  dvxCm: unknown,
  dvzCm: unknown,
): { dvx: number; dvz: number } | null {
  if (!from || typeof dvxCm !== "number" || typeof dvzCm !== "number" || !Number.isFinite(dvxCm) || !Number.isFinite(dvzCm)) return null;
  if (!onSled(from.mode, from.flags, from.vcol, from.interior)) return null;
  const w = sledFromWire(from.vcol)!;
  const d = Math.max(0, delayMs) / 1000;
  const ahead = Math.min(BUMP_LEAD_MAX_M, Math.abs(from.speed) * d) || 0;
  const mv = Math.hypot(myVx, myVz),
    back = Math.min(BUMP_LEAD_MAX_M, mv * d) || 0,
    k0 = mv > 1e-6 ? back / mv : 0;
  travelDir(fromVx, fromVz, VEL_MIN, from.yaw);
  const gap = segGap(from.x, from.z, from.x + DIR[0] * ahead, from.z + DIR[1] * ahead, px, pz, px - myVx * k0, pz - myVz * k0);
  if (!(gap <= SLED_R[myKind] + SLED_R[w.kind] + BUMP_LAG_M)) return null;
  if (!pushedAway(SEG[2], SEG[3], SEG[0], SEG[1], 0, 0, 0.3, dvxCm, dvzCm)) return null;
  const dvx = dvxCm / 100,
    dvz = dvzCm / 100,
    v = Math.hypot(dvx, dvz);
  const k = v > BUMP_MAX ? BUMP_MAX / v : 1;
  return { dvx: dvx * k, dvz: dvz * k };
}
