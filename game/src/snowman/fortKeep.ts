export const FORT_COLS = 5;
export const FORT_ROWS = 3;
export const FORT_SLOTS = FORT_COLS * FORT_ROWS;
export const FORT_ALL = (1 << FORT_SLOTS) - 1;
export const FORT_BW = 0.72;
export const FORT_BH = 0.36;
export const FORT_BD = 0.55;
export const FORT_ARC_R = 3.5;
export const FORT_ROOM_ID = -1;
export const FORT_ROOM_CAP = 12;
export const FORT_OWNER_CAP = 2;
export const FORT_KEEP_MIN = 3;
export const FORT_BUILD_RANGE_CM = 6000;
export const FORT_KNOCK_RANGE_CM = 4000;
const FORT_MOVE_CM = 50;
const FORT_TURN_MRAD = 20;
const WEAR_STEP_MS = 4 * 60_000;
const MELT_ALL_MS = 48 * 3_600_000;

const COL_ORDER = [2, 1, 3, 0, 4];

export const slotRow = (i: number): number => Math.floor(i / FORT_COLS);
export const slotCol = (i: number): number => COL_ORDER[i % FORT_COLS];
export const placedMask = (n: number): number => (1 << Math.max(0, Math.min(FORT_SLOTS, n))) - 1;

export function breakBits(slot: number): number {
  const col = slotCol(slot);
  let bits = 0;
  for (let i = 0; i < FORT_SLOTS; i++) if (slotCol(i) === col && slotRow(i) >= slotRow(slot)) bits |= 1 << i;
  return bits;
}

export function standingCount(n: number, mask: number): number {
  let c = 0;
  for (let b = placedMask(n) & ~mask; b; b &= b - 1) c++;
  return c;
}

export function slotPose(x: number, z: number, yaw: number, i: number, out: number[]): number[] {
  const row = slotRow(i);
  const th = ((slotCol(i) - (FORT_COLS - 1) / 2) * FORT_BW) / FORT_ARC_R;
  const cx = x - -Math.sin(yaw) * FORT_ARC_R,
    cz = z - -Math.cos(yaw) * FORT_ARC_R;
  const a = yaw + th;
  const shift = row % 2 ? 0.1 : 0;
  out[0] = cx - Math.sin(a) * FORT_ARC_R + Math.cos(a) * shift;
  out[1] = cz - Math.cos(a) * FORT_ARC_R - Math.sin(a) * shift;
  out[2] = a;
  out[3] = row;
  return out;
}

export interface KeptFort {
  owner: number;
  fid: number;
  x: number;
  z: number;
  yawMrad: number;
  n: number;
  mask: number;
  born: number;
  wear: number;
  at: number;
  tok?: string;
  ofid?: number;
}

export interface FortKeepSave {
  next: number;
  list: KeptFort[];
}

export type FortOut = [id: number, data: number[]];

const int = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

export function validFortPose(d: readonly unknown[]): boolean {
  return (
    d.length === 7 &&
    int(d[1], 1, 1e9) &&
    int(d[2], -5e6, 5e6) &&
    int(d[3], -5e6, 5e6) &&
    int(d[4], -3200, 3200) &&
    int(d[5], 1, FORT_SLOTS) &&
    int(d[6], 0, FORT_ALL)
  );
}

export class FortKeep {
  list: KeptFort[] = [];
  next = 1;
  dirty = false;

  constructor(private wearPerHour: (ms: number) => number) {}

  load(s: FortKeepSave | undefined | null): void {
    if (!s || !Array.isArray(s.list)) return;
    this.next = int(s.next, 1, 1e9) ? s.next : 1;
    this.list = s.list
      .filter((e) => e && int(e.fid, 1, 1e9) && typeof e.x === "number" && typeof e.z === "number" && int(e.n, 1, FORT_SLOTS))
      .slice(-FORT_ROOM_CAP);
  }

  save(): FortKeepSave {
    this.dirty = false;
    return { next: this.next, list: this.list };
  }

  private find(owner: number, fid: number): KeptFort | undefined {
    return this.list.find((e) => e.owner === owner && e.fid === fid);
  }

  private remove(e: KeptFort): void {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    this.dirty = true;
  }

  private knockIn(e: KeptFort, bits: number): void {
    const m = (e.mask | bits) & placedMask(e.n);
    if (m !== e.mask) this.dirty = true;
    e.mask = m;
    if (standingCount(e.n, e.mask) === 0) this.remove(e);
  }

  message(id: number, tok: string | undefined, d: readonly unknown[], sx: number | null, sz: number | null, now: number): { relay: boolean; out: FortOut[] } {
    const out: FortOut[] = [];
    const far = (x: number, z: number, r: number) => sx === null || sz === null || Math.hypot(x - sx, z - sz) > r;
    if (d[0] === 7) {
      if (!validFortPose(d)) return { relay: false, out };
      const [, fid, x, z, yawMrad, n, mask] = d as number[];
      const e = this.find(id, fid);
      if (e) {
        if (Math.hypot(x - e.x, z - e.z) > FORT_MOVE_CM || Math.abs(yawMrad - e.yawMrad) > FORT_TURN_MRAD) return { relay: false, out };
        if (n > e.n) {
          e.n = n;
          this.dirty = true;
        }
        this.knockIn(e, mask);
        return { relay: true, out };
      }
      if (standingCount(n, mask) === 0) return { relay: true, out };
      const back = tok
        ? this.list.find((o) => o.owner === FORT_ROOM_ID && o.tok === tok && o.ofid === fid && Math.hypot(x - o.x, z - o.z) <= FORT_MOVE_CM)
        : undefined;
      if (back) {
        out.push([FORT_ROOM_ID, [9, back.fid]]);
        this.remove(back);
        const n2 = Math.max(n, back.n);
        const mask2 = (mask | back.mask) & placedMask(n2);
        if (mask2 & ~mask) out.push([FORT_ROOM_ID, [8, id, fid, mask2 & ~mask]]);
        this.list.push({ ...back, owner: id, fid, n: n2, mask: mask2, at: now });
        this.dirty = true;
        return { relay: true, out };
      }
      if (far(x, z, FORT_BUILD_RANGE_CM)) return { relay: false, out };
      const mine = this.list.filter((o) => o.owner === id || (!!tok && o.owner === FORT_ROOM_ID && o.tok === tok));
      if (mine.length >= FORT_OWNER_CAP) {
        const old = mine.find((o) => o.owner === FORT_ROOM_ID) ?? mine[0];
        out.push(old.owner === FORT_ROOM_ID ? [FORT_ROOM_ID, [9, old.fid]] : [FORT_ROOM_ID, [10, id, old.fid, 0]]);
        this.remove(old);
      }
      if (this.list.length >= FORT_ROOM_CAP) {
        const old = this.list.find((o) => o.owner === FORT_ROOM_ID);
        // a room full of builders: shown live, not kept
        if (!old) return { relay: true, out };
        out.push([FORT_ROOM_ID, [9, old.fid]]);
        this.remove(old);
      }
      this.list.push({ owner: id, fid, x, z, yawMrad, n, mask: mask & placedMask(n), born: now, wear: 0, at: now, tok, ofid: fid });
      this.dirty = true;
      return { relay: true, out };
    }
    if (d[0] === 8) {
      if (d.length !== 4 || !int(d[1], FORT_ROOM_ID, 1e9) || !int(d[2], 1, 1e9) || !int(d[3], 1, FORT_ALL)) return { relay: false, out };
      const e = this.find(d[1] as number, d[2] as number);
      if (!e) return { relay: true, out };
      if (far(e.x, e.z, FORT_KNOCK_RANGE_CM)) return { relay: false, out };
      this.knockIn(e, d[3] as number);
      return { relay: true, out };
    }
    if (d[0] === 9) {
      if (d.length !== 2 || !int(d[1], 1, 1e9)) return { relay: false, out };
      const e = this.find(id, d[1] as number);
      if (e) this.remove(e);
      return { relay: true, out };
    }
    // only the room speaks for the room
    return { relay: false, out };
  }

  leave(id: number, now: number): FortOut[] {
    const out: FortOut[] = [];
    if (id <= 0) return out;
    for (const e of this.list.slice()) {
      if (e.owner !== id) continue;
      if (standingCount(e.n, e.mask) >= FORT_KEEP_MIN) {
        const kid = this.next++;
        out.push([FORT_ROOM_ID, [10, id, e.fid, kid]]);
        e.owner = FORT_ROOM_ID;
        e.fid = kid;
        e.at = now;
        this.dirty = true;
      } else {
        out.push([FORT_ROOM_ID, [10, id, e.fid, 0]]);
        this.remove(e);
      }
    }
    return out;
  }

  sweep(live: ReadonlySet<number>, now: number): FortOut[] {
    const out: FortOut[] = [];
    for (const id of new Set(this.list.map((e) => e.owner))) if (id > 0 && !live.has(id)) out.push(...this.leave(id, now));
    for (const e of this.list.slice()) {
      if (e.owner !== FORT_ROOM_ID || now - e.at < WEAR_STEP_MS) continue;
      const from = Math.max(e.at, now - MELT_ALL_MS);
      for (let t = from; t < now && e.wear < 1; t += WEAR_STEP_MS) e.wear += (this.wearPerHour(t) * Math.min(WEAR_STEP_MS, now - t)) / 3_600_000;
      if (now - e.at >= MELT_ALL_MS) e.wear = 1;
      e.at = now;
      this.dirty = true;
      if (e.wear >= 1) {
        out.push([FORT_ROOM_ID, [9, e.fid]]);
        this.remove(e);
      }
    }
    return out;
  }

  joinMessages(): FortOut[] {
    return this.list.map((e) => [e.owner, [7, e.fid, e.x, e.z, e.yawMrad, e.n, e.mask]]);
  }
}
