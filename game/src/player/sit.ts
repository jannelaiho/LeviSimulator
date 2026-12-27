import type { SimState } from "../sim";
import { spawnTaken } from "../sim";
import type { World } from "../types";
import { available, PRIORITY, registerAction } from "./actions";
import { isHotTubSeat, seatsNear, sittable, slotAt, slotHeight, slotsOf, type SeatSpot } from "../world/seats";
import { npcSeated, seatUse } from "../world/seats";
import { CABIN_BENCH, CABIN_FLOOR } from "../world/liftShapes";
import { crimeSpots, type WeaponSpot } from "./crimeSpots";
import { F, MODES } from "../net/protocol";
import { HIP_H, SHIN, THIGH, type Pose } from "../npc/rig";
import { seatedPose } from "../npc/anim";
import { SharedSeat } from "./sharedSeat";

const REACH = 1.5;
const CLOSE = 1.1;
const TAKEN_R = 0.35;
const TUB_PREFERENCE = 0.6;

interface RemoteLike {
  id: number;
  visible: boolean;
  muted?: boolean;
  cur: { x: number; z: number; mode: string | number; flags: number; interior: string } | null;
}

export interface SitOpts {
  world: World;
  getState: () => SimState;
  remotes?: () => Iterable<RemoteLike>;
  selfId?: () => number;
}

interface Cand {
  key: string;
  x: number;
  z: number;
  yaw: number;
  h: number;
  chair: boolean;
}

export const HIP_ON_SEAT = 0.1;
const ANKLE_H = HIP_H - THIGH - SHIN;
export const SEAT_HIP = 1.45;
export const SEAT_FRONT = 0.27;
export const THIGH_MIN = Math.atan2(SEAT_FRONT, HIP_ON_SEAT);
const FEET_SWAY = 0.14;
/** From the ankle to the tip of the boot, at size 1. */
export const BOOT_TOE = 0.23;
/** From the ankle to the back of the boot, at size 1. */
export const BOOT_HEEL = 0.1;

/**
 * Metres ahead of the hips: `room` is where the feet meet a low table, `front` where the closed front of the seat ends,
 * which the heels stay ahead of. With both too close for the boots, the toes win.
 */
export function benchLegs(p: Pose, h: number, scale: number, swayL: number, swayR: number, room = Infinity, front = 0): Pose {
  const hip = (h + HIP_ON_SEAT) / scale;
  p.crouch = HIP_H - hip;
  const drop = hip - ANKLE_H;
  let thigh = SEAT_HIP,
    shin = 0;
  const shinDrop = drop - THIGH * Math.cos(SEAT_HIP);
  if (shinDrop >= SHIN) thigh = Math.max(THIGH_MIN, Math.acos(Math.min(1, (drop - SHIN) / THIGH)));
  else shin = Math.acos(Math.max(0.2, shinDrop / SHIN));
  const ankleRoom = room / scale - BOOT_TOE;
  const natural = THIGH * Math.sin(thigh) + SHIN * Math.sin(shin);
  const clear = front > 0 ? front / scale + BOOT_HEEL : 0;
  const ankle = Math.min(Math.max(natural, clear), ankleRoom);
  if (ankle !== natural && Math.hypot(ankle, drop) <= THIGH + SHIN) {
    const toFoot = Math.atan2(ankle, drop);
    const bend = Math.acos(Math.hypot(ankle, drop) / (THIGH + SHIN));
    thigh = toFoot + bend;
    shin = toFoot - bend;
  }
  const sway = Math.min(FEET_SWAY, (ankleRoom - ankle) / SHIN);
  p.hipL = p.hipR = thigh;
  p.kneeL = thigh - shin - sway * Math.min(1, Math.max(0, swayL));
  p.kneeR = thigh - shin - sway * Math.min(1, Math.max(0, swayR));
  p.footPitch = 0;
  return p;
}

export function benchPose(p: Pose, t: number, seed: number, h: number, scale = 1): Pose {
  seatedPose(p, t, seed, false);
  return benchLegs(p, h, scale, 0.5 + 0.5 * Math.sin(t * 0.9 + seed), 0.5 + 0.5 * Math.sin(t * 0.9 + seed + 1.3));
}

/** On the bench of a gondola cabin, drawn at the rider's place in `seatedCabin`. */
export function cabinRidePose(t: Pose, time: number, seed: number, scale: number): Pose {
  benchPose(t, time, seed, CABIN_BENCH - CABIN_FLOOR, scale);
  t.rootY = CABIN_FLOOR;
  return t;
}

let opts: SitOpts | null = null;
let chairs: WeaponSpot[] | null = null;
const near: SeatSpot[] = [];
let cache: { t: number; x: number; z: number; c: Cand | null } = { t: -1, x: 0, z: 0, c: null };

const DEBUG = { sits: 0, stands: 0, last: null as Cand | null };
(globalThis as { __sit?: unknown }).__sit = {
  DEBUG,
  find: (s: SimState) => find(s, true),
  canSit: (s: SimState) => canSit(s),
  avail: (s: SimState) => available("E", s).map((e) => `${e.a.id}:${e.label}`),
};

function canSit(s: SimState): boolean {
  const p = s.player;
  if (p.mode !== "walk" || s.interior || p.bench || !p.grounded || s.blackout) return false;
  if (p.pee || s.shotski?.run) return false;
  const b = s.brawl;
  if (b && (b.downT > 0 || b.swing || b.eject)) return false;
  if (s.crime?.weapon) return false;
  return true;
}

function remoteSitters(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const it = opts?.remotes?.();
  if (!it) return out;
  const walk = MODES.indexOf("walk");
  for (const r of it) {
    const c = r.cur;
    if (!r.visible || !c || c.interior) continue;
    if ((c.mode === "walk" || c.mode === walk) && c.flags & F.seated) out.push({ x: c.x, z: c.z });
  }
  return out;
}

const shared = new SharedSeat();

function friendInMySeat(x: number, z: number): number {
  const it = opts?.remotes?.();
  let low = -1;
  if (!it) return low;
  const walk = MODES.indexOf("walk");
  for (const r of it) {
    const c = r.cur;
    if (!r.visible || r.muted || !c || c.interior || !(c.flags & F.seated) || (c.mode !== "walk" && c.mode !== walk)) continue;
    if (Math.abs(c.x - x) < TAKEN_R && Math.abs(c.z - z) < TAKEN_R && (low < 0 || r.id < low)) low = r.id;
  }
  return low;
}

/** Whether to get up from an outdoor seat that a friend took in the same moment. */
export function sharedSeatGivesWay(s: SimState, now: number): boolean {
  const b = s.player.bench;
  const friend = b && s.player.mode === "walk" && !s.interior ? friendInMySeat(b.x, b.z) : -1;
  return shared.givesWay(now, opts?.selfId?.() ?? -1, friend);
}

function find(s: SimState, force = false): Cand | null {
  if (!opts) return null;
  const p = s.player;
  const now = performance.now();
  if (!force && now - cache.t < 100 && cache.x === p.x && cache.z === p.z) return cache.c;
  let best: Cand | null = null,
    bd = REACH;
  const others = remoteSitters();
  const free = (x: number, z: number) => !others.some((o) => Math.abs(o.x - x) < TAKEN_R && Math.abs(o.z - z) < TAKEN_R);
  for (const st of seatsNear(p.x, p.z, REACH, near)) {
    const n = slotsOf(st);
    for (let i = 0; i < n; i++) {
      const q = slotAt(st, i);
      const real = Math.hypot(q.x - p.x, q.z - p.z);
      const d = real - (isHotTubSeat(st.key) ? TUB_PREFERENCE : 0);
      if (real >= REACH || d >= bd || !free(q.x, q.z) || npcSeated(`${st.key}:${i}`)) continue;
      const g = opts.world.heightAt(q.x, q.z);
      if (Math.abs(g - p.y) > 0.8) continue;
      const h = slotHeight(st, g);
      if (!sittable(h)) continue;
      bd = d;
      best = { key: `${st.key}:${i}`, x: q.x, z: q.z, yaw: st.yaw, h, chair: false };
    }
  }
  chairs ??= crimeSpots(opts.world).weapons.filter((w) => w.w === "chair");
  for (const c of chairs) {
    if (Math.abs(c.x - p.x) > REACH || Math.abs(c.z - p.z) > REACH) continue;
    const x = c.x + Math.sin(c.yaw) * 0.03,
      z = c.z + Math.cos(c.yaw) * 0.03;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d >= bd || spawnTaken(s, c.key) || !free(x, z) || npcSeated(c.key)) continue;
    bd = d;
    best = { key: c.key, x, z, yaw: c.yaw, h: 0.47, chair: true };
  }
  cache = { t: now, x: p.x, z: p.z, c: best };
  return best;
}

export function initSitting(o: SitOpts): void {
  opts = o;
  seatUse.gone = (key) => spawnTaken(o.getState(), key);
  seatUse.players = (out) => {
    let n = 0;
    const put = (x: number, z: number, key: string | null) => {
      const e = out[n] ?? (out[n] = { x: 0, z: 0, key: null });
      e.x = x;
      e.z = z;
      e.key = key;
      n++;
    };
    const s = o.getState(),
      b = s.player.bench;
    if (b && s.player.mode === "walk" && !s.interior) put(b.x, b.z, b.key);
    for (const r of remoteSitters()) put(r.x, r.z, null);
    return n;
  };
  const sitBand = (id: string, priority: number, close: boolean) =>
    registerAction({
      id,
      priority,
      focus: "static",
      label: (s) => {
        if (!canSit(s)) return null;
        const c = find(s);
        if (!c || (close && Math.hypot(c.x - s.player.x, c.z - s.player.z) > CLOSE)) return null;
        return c.chair ? "Sit on the chair" : isHotTubSeat(c.key) ? "Get in the hot tub" : "Sit down";
      },
      at: (s) => {
        const c = canSit(s) ? find(s) : null;
        return c ? { x: c.x, z: c.z } : null;
      },
      run: (s, commands) => {
        const c = canSit(s) ? find(s, true) : null;
        if (!c) return false;
        commands.push({ type: "benchSit", seat: { x: c.x, z: c.z, yaw: c.yaw, h: c.h, key: c.key } });
        DEBUG.sits++;
        DEBUG.last = c;
      },
    });
  sitBand("sit:sit", PRIORITY.door - 20, false);
  sitBand("sit:here", PRIORITY.door + 5, true);
  registerAction({
    id: "sit:beside",
    priority: PRIORITY.talk + 5,
    focus: "static",
    label: (s) => {
      if (!canSit(s)) return null;
      const c = find(s);
      if (!c || c.chair || Math.hypot(c.x - s.player.x, c.z - s.player.z) > CLOSE) return null;
      const seat = c.key.slice(0, c.key.lastIndexOf(":") + 1);
      for (const k of seatUse.claims.keys()) if (k.startsWith(seat) && npcSeated(k)) return "Sit down";
      return null;
    },
    run: (s, commands) => {
      const c = canSit(s) ? find(s, true) : null;
      if (!c) return false;
      commands.push({ type: "benchSit", seat: { x: c.x, z: c.z, yaw: c.yaw, h: c.h, key: c.key } });
      DEBUG.sits++;
      DEBUG.last = c;
    },
  });
  registerAction({
    id: "sit:stand",
    standing: true,
    priority: PRIORITY.seat,
    focus: "static",
    label: (s) =>
      s.player.bench && s.player.mode === "walk" && !s.interior ? (isHotTubSeat(s.player.bench.key) ? "Get out of the hot tub" : "Stand up") : null,
    run: (s, commands) => {
      if (!s.player.bench) return false;
      commands.push({ type: "benchSit", seat: null });
      DEBUG.stands++;
    },
  });
}
