/**
 * Player-built snow forts: the layout every client draws from a few numbers, and the room's memory of them. Pure: no
 * DOM, no three.js; the worker reaches it through src/snowman/keep.ts (SnowKeep.forts), which owns the room's storage.
 *
 * A fort is a low curved wall of packed-snow blocks, FORT_COLS columns and up to FORT_ROWS high, bowed round the
 * builder. Its whole shape follows from where its middle block stands (x, z) and which way its builder faced (yaw),
 * so the wire carries only that, how many blocks are placed and which of them are knocked off.
 *
 * On the knock relay (src/props/knockNet.ts):
 *   7  my fort stands / grew:      [7, fid, xCm, zCm, yawMrad, placed, brokenMask]
 *   8  blocks knocked off a fort:  [8, ownerId, fid, brokenBits]
 *   9  my fort is gone:            [9, fid]
 *   10 from the room (player -1):  [10, ownerId, fid, roomFid]  the builder left; the fort is the room's now (0: gone)
 * The room sends 7 and 9 as FORT_ROOM_ID for its own forts, and a knock on one is [8, -1, roomFid, bits].
 * Rules match the room's snowmen: kept per builder and per room, handed to the room when the builder leaves with
 * enough of it standing, melted by the shared weather.
 */

export const FORT_COLS = 5;
export const FORT_ROWS = 3;
export const FORT_SLOTS = FORT_COLS * FORT_ROWS;
export const FORT_ALL = (1 << FORT_SLOTS) - 1;
/** block size (m): long side along the wall, height, depth */
export const FORT_BW = 0.72;
export const FORT_BH = 0.36;
export const FORT_BD = 0.55;
/** the wall bows round a point this far behind its middle (m) */
export const FORT_ARC_R = 3.5;
/** the room's own sender id and owner (as SNOW_ROOM_ID: negative, so never a player) */
export const FORT_ROOM_ID = -1;
export const FORT_ROOM_CAP = 12;
/** a builder's two plus, as with snowmen, the room's ones left by the same page token */
export const FORT_OWNER_CAP = 2;
/** the room keeps a fort whose builder left only with at least this many blocks standing */
export const FORT_KEEP_MIN = 3;
/** a new fort must be this close to its builder (cm) */
export const FORT_BUILD_RANGE_CM = 6000;
/** a knock must come from this close (cm) */
export const FORT_KNOCK_RANGE_CM = 4000;
/** an owner's re-announcement may not move a fort (cm, mrad of rounding slack) */
const FORT_MOVE_CM = 50;
const FORT_TURN_MRAD = 20;
const WEAR_STEP_MS = 4 * 60_000;
const MELT_ALL_MS = 48 * 3_600_000;

/** blocks are placed middle column first, outwards, a row at a time */
const COL_ORDER = [2, 1, 3, 0, 4];

export const slotRow = (i: number): number => Math.floor(i / FORT_COLS);
export const slotCol = (i: number): number => COL_ORDER[i % FORT_COLS];
/** bits of the first `n` slots */
export const placedMask = (n: number): number => (1 << Math.max(0, Math.min(FORT_SLOTS, n))) - 1;

/** the slot's block and every block above it in its column: what falls when it breaks */
export function breakBits(slot: number): number {
  const col = slotCol(slot);
  let bits = 0;
  for (let i = 0; i < FORT_SLOTS; i++) if (slotCol(i) === col && slotRow(i) >= slotRow(slot)) bits |= 1 << i;
  return bits;
}

/** blocks placed and not knocked off */
export function standingCount(n: number, mask: number): number {
  let c = 0;
  for (let b = placedMask(n) & ~mask; b; b &= b - 1) c++;
  return c;
}

/**
 * where slot `i` of a fort whose middle block is at (x, z), built facing `yaw`, stands: out = [x, z, blockYaw, row].
 * The block's long side runs along the wall; blockYaw turns a box whose x axis is that side.
 */
export function slotPose(x: number, z: number, yaw: number, i: number, out: number[]): number[] {
  const row = slotRow(i);
  const th = ((slotCol(i) - (FORT_COLS - 1) / 2) * FORT_BW) / FORT_ARC_R;
  const cx = x - -Math.sin(yaw) * FORT_ARC_R,
    cz = z - -Math.cos(yaw) * FORT_ARC_R;
  const a = yaw + th;
  // odd rows sit a little along the wall, like laid bricks
  const shift = row % 2 ? 0.1 : 0;
  out[0] = cx - Math.sin(a) * FORT_ARC_R + Math.cos(a) * shift;
  out[1] = cz - Math.cos(a) * FORT_ARC_R - Math.sin(a) * shift;
  out[2] = a;
  out[3] = row;
  return out;
}

export interface KeptFort {
  /** builder's player id, or FORT_ROOM_ID once the room owns it */
  owner: number;
  fid: number;
  x: number;
  z: number;
  yawMrad: number;
  n: number;
  mask: number;
  born: number;
  /** 0..1 melted */
  wear: number;
  /** wear counted up to this time (ms) */
  at: number;
  /** the builder's page token and fid, so a builder back on a fresh socket takes their fort back */
  tok?: string;
  ofid?: number;
}

export interface FortKeepSave {
  next: number;
  list: KeptFort[];
}

/** a relay message to send as player `id` (FORT_ROOM_ID: the room itself) */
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
  /** set on every change; the room saves and clears it */
  dirty = false;

  /** `wearPerHour(ms)`: share of a fort the weather melts in an hour at that wall-clock time */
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

  /** knocked-off bits land; a fort with nothing left standing is forgotten */
  private knockIn(e: KeptFort, bits: number): void {
    const m = (e.mask | bits) & placedMask(e.n);
    if (m !== e.mask) this.dirty = true;
    e.mask = m;
    if (standingCount(e.n, e.mask) === 0) this.remove(e);
  }

  /**
   * a knock relay message of type 7–10 from player `id` standing at (sx, sz) cm (null: position unknown). Records
   * what it says and returns whether to relay it, with any messages the room sends because of it.
   */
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
        // the builder is back on a new socket and still has it: theirs again, as the room knew it (blocks knocked
        // off meanwhile stay off, and the builder hears which), and the room's copy goes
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
        if (!old) return { relay: true, out }; // a room full of builders still here: shown live, not kept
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

  /** player `id` has left the room: a fort with enough standing becomes the room's, a stub goes */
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

  /** builders not in `live` are gone (the room woke from storage); then melt the room's own by the weather */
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

  /** what a joiner hears: each fort as its builder's (or the room's) relay message */
  joinMessages(): FortOut[] {
    return this.list.map((e) => [e.owner, [7, e.fid, e.x, e.z, e.yawMrad, e.n, e.mask]]);
  }
}
