/**
 * (sit) Outdoor seats the player can sit on (src/player/sit.ts): a flat list filled by whoever places a seat-like
 * prop (bus shelters, yard hide benches, picnic tables, swings, the XC kota logs), plus the street / square / venue
 * benches, which live in the props' knockables (so a knocked-over bench is no seat) and are read live.
 *
 * A seat: (x, z) = middle of the sitting line at hip depth, y = ground, yaw = the way a sitter faces
 * (forward = (-sin yaw, -cos yaw)), h = seat height above the ground, w = usable width (one sitter per ~0.6 m).
 * A flat seat (a bench or a planter rim drawn level on sloping ground) has its surface at y + h, y being the height
 * its mesh stands on: the height above the ground then differs from slot to slot (slotHeight), and a slot whose
 * surface is too low or too high above the ground there is no seat.
 * Layouts are the same for everyone, so a remote player's seat height is looked up here too (src/net/remotes.ts).
 */
import { propsRegistry } from "./props";

export interface SeatSpot {
  key: string;
  x: number;
  z: number;
  y: number;
  yaw: number;
  h: number;
  w: number;
  /** knockable id (street benches): no seat while it is knocked down */
  kid?: number;
  /** the surface is level at y + h: the height above the ground is measured per slot */
  flat?: boolean;
}

/** Stable yard-seat ids distinguish hot tubs from ordinary benches and chairs. */
export function isHotTubSeat(key: string): boolean {
  return key.startsWith("y:hotTubs:");
}

/** room per sitter along a bench (m) */
export const SEAT_ROOM = 0.6;
/** seat heights above the ground somebody can sit at with their feet on the ground (m) */
export const SEAT_H_MIN = 0.3;
export const SEAT_H_MAX = 0.58;
/** benches in the props' knockables: sitting line 0.05 m behind the middle of the slats, seat top ~0.48 m, 1.5 m between the armrests */
const BENCH = { back: 0.05, h: 0.48, w: 1.5 };

const list: SeatSpot[] = [];
const CELL = 16;
const cells = new Map<number, SeatSpot[]>();
const ckey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
function insert(s: SeatSpot): void {
  const k = ckey(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
  const l = cells.get(k);
  if (l) l.push(s);
  else cells.set(k, [s]);
}
let benchesIn = false;
function benches(): void {
  if (benchesIn) return;
  const props = propsRegistry.current;
  if (!props) return;
  benchesIn = true;
  for (const k of props.knockables()) {
    if (k.kind !== "bench") continue;
    // bench front = its local +z; a sitter faces that way (yaw + π), hips a little behind the middle
    const fx = Math.sin(k.yaw),
      fz = Math.cos(k.yaw);
    insert({
      key: `b${k.id}`,
      x: k.x - fx * BENCH.back,
      z: k.z - fz * BENCH.back,
      y: k.y,
      yaw: k.yaw + Math.PI,
      h: BENCH.h,
      w: BENCH.w,
      kid: k.id,
      flat: true,
    });
  }
}

/**
 * Register a seat. (x, z) is the middle of the seat surface, `yaw` the way a sitter faces, h the seat height,
 * w its usable width. key must be stable across clients (made from the placement).
 */
export function addSeat(key: string, x: number, z: number, y: number, yaw: number, h: number, w: number, flat = false): void {
  if (!Number.isFinite(x + z + y + yaw + h + w)) return;
  const s: SeatSpot = { key, x, z, y, yaw, h, w, flat };
  list.push(s);
  insert(s);
}

/** Seats with any part within r of (x, z) (knocked-over benches left out). */
export function seatsNear(x: number, z: number, r: number, out: SeatSpot[] = []): SeatSpot[] {
  benches();
  out.length = 0;
  const props = propsRegistry.current;
  const c0x = Math.floor((x - r - 2) / CELL),
    c1x = Math.floor((x + r + 2) / CELL);
  const c0z = Math.floor((z - r - 2) / CELL),
    c1z = Math.floor((z + r + 2) / CELL);
  for (let cz = c0z; cz <= c1z; cz++)
    for (let cx = c0x; cx <= c1x; cx++) {
      const l = cells.get(ckey(cx, cz));
      if (!l) continue;
      for (const s of l) {
        const m = r + s.w / 2;
        if (Math.abs(s.x - x) > m || Math.abs(s.z - z) > m) continue;
        if (s.kid !== undefined && props?.knockedDown(s.kid)) continue;
        out.push(s);
      }
    }
  return out;
}

/** How many sit side by side. */
export const slotsOf = (s: SeatSpot): number => Math.max(1, Math.floor(s.w / SEAT_ROOM + 1e-6));

/** Hip position of slot i (into `out` when given). */
export function slotAt(s: SeatSpot, i: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  const n = slotsOf(s);
  const o = (i - (n - 1) / 2) * (s.w / n);
  // right of a sitter facing yaw = (cos yaw, -sin yaw)
  out.x = s.x + Math.cos(s.yaw) * o;
  out.z = s.z - Math.sin(s.yaw) * o;
  return out;
}

/** Height of the seat's surface above `ground`, the ground height (World.heightAt) under a slot's hip point. */
export const slotHeight = (s: SeatSpot, ground: number): number => (s.flat ? s.y + s.h - ground : s.h);
/** Can somebody sit at this height above the ground (feet on the ground, not crouching on a kerb)? A seat at a limit
 * counts: its height comes out of a subtraction, a hair over or under. */
export const sittable = (h: number): boolean => h >= SEAT_H_MIN - 1e-6 && h <= SEAT_H_MAX + 1e-6;

const tmp: SeatSpot[] = [];
const _slot = { x: 0, z: 0 };
/** Seat height for somebody sitting at (x, z) on ground height y (remote players), or the usual bench height. */
export function seatHeightAt(x: number, z: number, y: number): number {
  let best = 0.48,
    bd = 0.5;
  for (const s of seatsNear(x, z, 0.5, tmp))
    for (let i = 0, n = slotsOf(s); i < n; i++) {
      const p = slotAt(s, i, _slot);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) {
        bd = d;
        best = slotHeight(s, y);
      }
    }
  return best;
}

/** debug / tests */
export const SEATS_DEBUG = { list, count: () => list.length };
(globalThis as { __seats?: unknown }).__seats = { list, seatsNear, slotsOf, slotAt, slotHeight, sittable };

// ---------------------------------------------------------------- (npcsit) who sits where: NPCs and players share the slots
/**
 * Slot keys: `${seat.key}:${i}` for seat slots (same as PlayerState.bench.key), the terrace chair's own key
 * (`w:chair:<venue>`). NPC sitters (src/npc/sitters.ts) claim a slot when they pick it: soft while still walking
 * to it, hard from the moment they turn to sit. The player's "Sit down" (src/player/sit.ts) skips hard claims only,
 * so a slot an NPC is still walking towards can be taken (the NPC then gives up on it); NPCs never pick a slot a
 * player (local or remote) sits on, and get up when one sits down on theirs.
 */
export interface SlotClaim {
  who: object;
  hard: boolean;
}
const claims = new Map<string, SlotClaim>();
export const slotKeyOf = (s: SeatSpot, i: number): string => `${s.key}:${i}`;
export const seatUse = {
  /** src/player/sit.ts: hip points of the players seated right now (the local one with its slot key, remote ones by position) */
  players: null as null | ((out: { x: number; z: number; key: string | null }[]) => number),
  /** src/player/sit.ts: a spawn (terrace chair) is gone: picked up / carried off (src/sim/crime.ts spawnTaken) */
  gone: null as null | ((key: string) => boolean),
  claims,
};
/** An NPC's claim on a slot (undefined = none). */
export const slotClaim = (key: string): SlotClaim | undefined => claims.get(key);
/** Is the slot held by a seated (or sitting-down) NPC? The player's "Sit down" skips those. */
export const npcSeated = (key: string): boolean => claims.get(key)?.hard === true;
/** Claim (or re-claim) a slot for `who`; false when someone else holds it. */
export function claimSlot(key: string, who: object, hard: boolean): boolean {
  const c = claims.get(key);
  if (c && c.who !== who) return false;
  if (c) c.hard = hard;
  else claims.set(key, { who, hard });
  return true;
}
export function releaseSlot(key: string, who: object): void {
  if (claims.get(key)?.who === who) claims.delete(key);
}
Object.assign((globalThis as { __seats?: object }).__seats ?? {}, { claims, npcSeated }); // (npcsit) tests
