import { isLeftOut } from "./propsTypes";
import { propsRegistry } from "./propsRegistry";

export interface SeatSpot {
  key: string;
  x: number;
  z: number;
  y: number;
  yaw: number;
  h: number;
  w: number;
  kid?: number;
  flat?: boolean;
}

export function isHotTubSeat(key: string): boolean {
  return key.startsWith("y:hotTubs:");
}

export const SEAT_ROOM = 0.6;
export const SEAT_H_MIN = 0.3;
export const SEAT_H_MAX = 0.58;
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
    if (k.kind !== "bench" || isLeftOut(k)) continue;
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

export function addSeat(key: string, x: number, z: number, y: number, yaw: number, h: number, w: number, flat = false): void {
  if (!Number.isFinite(x + z + y + yaw + h + w)) return;
  const s: SeatSpot = { key, x, z, y, yaw, h, w, flat };
  list.push(s);
  insert(s);
}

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

export const slotsOf = (s: SeatSpot): number => Math.max(1, Math.floor(s.w / SEAT_ROOM + 1e-6));

export function slotAt(s: SeatSpot, i: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  const n = slotsOf(s);
  const o = (i - (n - 1) / 2) * (s.w / n);
  out.x = s.x + Math.cos(s.yaw) * o;
  out.z = s.z - Math.sin(s.yaw) * o;
  return out;
}

export const slotHeight = (s: SeatSpot, ground: number): number => (s.flat ? s.y + s.h - ground : s.h);
export const sittable = (h: number): boolean => h >= SEAT_H_MIN - 1e-6 && h <= SEAT_H_MAX + 1e-6;

const tmp: SeatSpot[] = [];
const _slot = { x: 0, z: 0 };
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

export const SEATS_DEBUG = { list, count: () => list.length };
(globalThis as { __seats?: unknown }).__seats = { list, seatsNear, slotsOf, slotAt, slotHeight, sittable };

// NPC slot claims are soft while walking, hard once sitting; players skip only hard claims.
export interface SlotClaim {
  who: object;
  hard: boolean;
}
const claims = new Map<string, SlotClaim>();
export const slotKeyOf = (s: SeatSpot, i: number): string => `${s.key}:${i}`;
export const seatUse = {
  players: null as null | ((out: { x: number; z: number; key: string | null }[]) => number),
  gone: null as null | ((key: string) => boolean),
  claims,
};
export const slotClaim = (key: string): SlotClaim | undefined => claims.get(key);
export const npcSeated = (key: string): boolean => claims.get(key)?.hard === true;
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
Object.assign((globalThis as { __seats?: object }).__seats ?? {}, { claims, npcSeated });
