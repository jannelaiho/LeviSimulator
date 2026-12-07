/**
 * (sit) Sit on outdoor benches and chairs: street / square / venue benches, bus-shelter benches, yard hide benches,
 * picnic tables, swings, hot tubs, the XC kota logs (src/world/seats.ts) and the terrace chairs by bars (the ones
 * you can also pick up: src/player/crimeSpots.ts).
 *
 *   E            sit on the free seat nearest to you (a bench takes as many as it is wide)
 *   Hold E       at a terrace chair: pick it up instead (the minor pick-up is the hold variant, src/player/actions.ts)
 *   E / WASD / Space   stand up (to a free spot in front of the seat, sim/sit.ts)
 *
 * The sim keeps the seat (PlayerState.bench) and pins the player to it. The avatar draws the seated pose
 * (benchPose); on the wire it is mode "walk" + F.seated (bit 16, otherwise unused on foot): other clients draw the
 * same pose with the seat height from their own copy of the seat list. Old clients just see somebody standing there.
 */
import type { SimState } from "../sim";
import { spawnTaken } from "../sim";
import type { World } from "../types";
import { available, PRIORITY, registerAction } from "./actions";
import { seatsNear, sittable, slotAt, slotHeight, slotsOf, type SeatSpot } from "../world/seats";
import { npcSeated, seatUse } from "../world/seats"; // (npcsit) slots NPCs sit on
import { crimeSpots, type WeaponSpot } from "./crimeSpots";
import { F, MODES } from "../net/protocol";
import { HIP_H, SHIN, THIGH, type Pose } from "../npc/rig";
import { seatedPose } from "../npc/anim";

/** reach from the player to a seat's hip point (m) */
const REACH = 1.5;
/** this close to a seat it outranks a door (m) */
const CLOSE = 1.1;
/** a remote player this close to a slot (on foot, F.seated) is sitting on it */
const TAKEN_R = 0.35;

interface RemoteLike {
  visible: boolean;
  cur: { x: number; z: number; mode: string | number; flags: number; interior: string } | null;
}

export interface SitOpts {
  world: World;
  getState: () => SimState;
  /** other players (src/net/remotes.ts RemotePlayers.map.values()) */
  remotes?: () => Iterable<RemoteLike>;
}

interface Cand {
  key: string;
  x: number;
  z: number;
  yaw: number;
  h: number;
  chair: boolean;
}

const hotTubSeat = (key: string): boolean => key.startsWith("y:hotTubs:");

/** hip joint above the seat surface (m, at scale 1) */
export const HIP_ON_SEAT = 0.1;
/** ankle above the sole of the boot (m, at scale 1): a standing rig's straight legs end here */
const ANKLE_H = HIP_H - THIGH - SHIN;
/** thighs on the seat: hip angle from hanging straight down (rad) */
const SEAT_HIP = 1.45;
/** from the hips to the seat's front edge (m): a bench's slats or a planter's timber cap */
export const SEAT_FRONT = 0.27;
/** the thighs slope down no further than this, so they stay on the seat out to its front edge; past it a short
 * sitter's feet hang a little above the ground (rad from hanging straight down) */
export const THIGH_MIN = Math.atan2(SEAT_FRONT, HIP_ON_SEAT);
/** how far forward the feet move at most when a sitter shifts them (rad of shin) */
const FEET_SWAY = 0.14;

/**
 * Hips at the seat surface and the feet on the ground for a seat h metres above it, drawn at `scale`: the shins
 * angle forward on a low seat, the thighs slope down on a high one, but never into the seat (a child or a short
 * sitter on a high seat lets its feet dangle).
 * sway 0..1 per leg moves that foot forward, which only lifts it, so a foot never goes below the ground.
 */
export function benchLegs(p: Pose, h: number, scale: number, swayL: number, swayR: number): Pose {
  const hip = (h + HIP_ON_SEAT) / scale;
  p.crouch = HIP_H - hip;
  const drop = hip - ANKLE_H;
  let thigh = SEAT_HIP,
    shin = 0;
  const shinDrop = drop - THIGH * Math.cos(SEAT_HIP);
  if (shinDrop >= SHIN) thigh = Math.max(THIGH_MIN, Math.acos(Math.min(1, (drop - SHIN) / THIGH)));
  else shin = Math.acos(Math.max(0.2, shinDrop / SHIN));
  p.hipL = p.hipR = thigh;
  p.kneeL = thigh - shin - FEET_SWAY * Math.min(1, Math.max(0, swayL));
  p.kneeR = thigh - shin - FEET_SWAY * Math.min(1, Math.max(0, swayR));
  p.footPitch = 0;
  return p;
}

/** Seated pose for a seat h metres high (same as the indoor seats, src/interiors/life.ts sitPose), drawn at `scale`. */
export function benchPose(p: Pose, t: number, seed: number, h: number, scale = 1): Pose {
  seatedPose(p, t, seed, false);
  return benchLegs(p, h, scale, 0.5 + 0.5 * Math.sin(t * 0.9 + seed), 0.5 + 0.5 * Math.sin(t * 0.9 + seed + 1.3));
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
  if (p.pee || s.shotski?.run) return false; // standing at a shot ski
  const b = s.brawl;
  if (b && (b.downT > 0 || b.swing || b.eject)) return false;
  if (s.crime?.weapon) return false; // a shovel / chair / gun in your fist: no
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

/** The free seat (slot) nearest to the player within reach. */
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
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d >= bd || !free(q.x, q.z) || npcSeated(`${st.key}:${i}`)) continue; // (npcsit) an NPC sits there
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
    // chair back at its local +z: a sitter faces local -z (= its yaw), hips a few cm towards the back
    const x = c.x + Math.sin(c.yaw) * 0.03,
      z = c.z + Math.cos(c.yaw) * 0.03;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d >= bd || spawnTaken(s, c.key) || !free(x, z) || npcSeated(c.key)) continue; // (npcsit)
    bd = d;
    best = { key: c.key, x, z, yaw: c.yaw, h: 0.47, chair: true };
  }
  cache = { t: now, x: p.x, z: p.z, c: best };
  return best;
}

/** main.ts: once, after the world and the net exist. */
export function initSitting(o: SitOpts): void {
  opts = o;
  // (npcsit) NPC sitters (src/npc/sitters.ts) read who sits where and which terrace chairs are gone through seats.ts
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
  // two bands: from up to REACH away a seat ranks below doors, NPC talk, vehicles and happenings (above lifts);
  // standing right at it (CLOSE) it ranks just above a door (terrace chairs and venue benches stand by the doors)
  const sitBand = (id: string, priority: number, close: boolean) =>
    registerAction({
      id,
      priority,
      focus: "static",
      label: (s) => {
        if (!canSit(s)) return null;
        const c = find(s);
        if (!c || (close && Math.hypot(c.x - s.player.x, c.z - s.player.z) > CLOSE)) return null;
        return c.chair ? "Sit on the chair" : hotTubSeat(c.key) ? "Get in the hot tub" : "Sit down";
      },
      at: (s) => {
        // (touch3) world tag over the seat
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
  // (npcsit) right at the free half of a bench somebody (an NPC) already sits on: sitting down beats "Talk to" the sitter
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
    priority: PRIORITY.seat, // like getting out of a car
    focus: "static",
    label: (s) => (s.player.bench && s.player.mode === "walk" && !s.interior ? (hotTubSeat(s.player.bench.key) ? "Get out of the hot tub" : "Stand up") : null),
    run: (s, commands) => {
      if (!s.player.bench) return false;
      commands.push({ type: "benchSit", seat: null });
      DEBUG.stands++;
    },
  });
}
