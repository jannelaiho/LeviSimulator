/**
 * Things players drop on the ground for anyone to pick up: the wire format and the room's table of them. Pure TS
 * (no DOM, no three.js, no game data imports), shared by the client (src/drops) and the Worker (worker/room.ts),
 * which is the authority on who gets a dropped thing. Nothing here is stored: the table lives in the room's memory.
 *
 * Only for clients and servers that both announce FX_DROPS (src/net/protocol.ts): an older server never sees these
 * tags, an older client is never sent them.
 *
 * Client -> server
 *   ["m", 0, nonce, code, x, y, z, yaw, a, b]   I dropped this here (cm, yaw 0..4095; code / a / b: dropCodeOk, dataOk)
 *   ["m", 1, id]                                 I pick up item id
 * Server -> client
 *   ["M", 0, nonce, ...WireDrop]                 an item lies there (nonce: the dropper's own, 0 to everyone else)
 *   ["M", 1, id, taker]                          item id is gone: taker = the player who got it, 0 = cleared away
 *   ["M", 2, nonce]                              (to the dropper only) your drop was refused: keep it
 *   ["M", 3, id]                                 (to the grabber only) you cannot take it from there: it stays
 *   Welcome.drops                                the items lying about when you join
 *   Welcome.dv                                   [lo, hi, ...taken]: what the room vouches for about your page's drops
 *                                                (DropTable.vouch); absent = it cannot say, and a drop in doubt is lost
 */

/** [id, dropper, code, x, y, z, yaw, a, b, ageMs] */
export type WireDrop = [number, number, number, number, number, number, number, number, number, number];
export const DROP_TAG = "m";
export const DROP_TAG_S = "M";
export const OP_DROP = 0;
export const OP_GRAB = 1;
export const OP_GONE = 1;
export const OP_REFUSED = 2;
export const OP_NOGRAB = 3;

/** items a room keeps at most; past this the oldest goes (out of sight on the clients when they can) */
export const DROP_CAP = 24;
/** items one player can have lying about; their own oldest goes first */
export const DROP_PER_PLAYER = 8;
/** clients clear an item away out of sight after this (ms) */
export const DROP_LIFE_MS = 15 * 60_000;
/** the room forgets an item after this whatever the clients see (ms) */
export const DROP_HARD_MS = 20 * 60_000;
/** a drop lies within this of the dropper's last state (cm); a grab reaches this far (lag slack) */
export const DROP_RANGE_CM = 400;
export const GRAB_RANGE_CM = 600;
/** token buckets: drops per second (burst), grabs per second (burst) */
export const DROP_RATE = 1;
export const DROP_BURST = 3;
export const GRAB_RATE = 4;
export const GRAB_BURST = 4;

// ---------------------------------------------------------------- what may lie about

/** code = category base + index. Weapons: 100 + the weapon's wire-table index (src/combat/weapons.ts weaponIndex). */
export const CODE_WEAPON = 100;
/** guns: 200 + index in GUN_IDS */
export const CODE_GUN = 200;
/** a take-away drink: 300 + index in DROP_DRINKS */
export const CODE_DRINK = 300;
/** a pack of cigarettes */
export const CODE_CIGS = 400;
/** a pocket thing: 500 + index in POCKET_IDS (src/loot/defs.ts) */
export const CODE_POCKET = 500;
/** a stolen pair of skis (a = its item id, b = its model: index in src/sim/vehicle.ts STOLEN_MODELS) */
export const CODE_SKIS = 600;

/** how many entries WEAPON_IDS has (tests/drops-unit.mjs checks it against src/combat/weapons.ts) */
export const WEAPON_N = 24;
/** weapon indices that never lie about: the snowball (snow again), the four guns (CODE_GUN) and the pebble */
export const NO_WEAPON: readonly number[] = [8, 11, 12, 13, 14, 24];
export const GUN_N = 4;
export const POCKET_N = 10;
/** the take-away drinks (src/sim/carry.ts SIPS, same order; tests/drops-unit.mjs checks) */
export const DROP_DRINKS: readonly string[] = [
  "beer",
  "lonkero",
  "glogi",
  "coffee",
  "water",
  "cider",
  "vissy",
  "teraglogi",
  "minttu",
  "gambina",
  "kuohari",
  "flask",
  "ipa",
  "stout",
  "gt",
  "revontuli",
  "vodkapatteri",
  "wine",
  "avec",
  "kaakao",
  "patteri",
  "whitewine",
];
/** stolen ski and board models (src/sim/vehicle.ts STOLEN_MODELS; tests/drops-unit.mjs checks) */
export const SKI_MODEL_N = 10;

// The room cannot see inventories, so a modified client could put anything from the fixed list down. These caps
// keep what it can mint to what the game itself hands out (tests/drops-unit.mjs checks them against the game data).
/** most wear left on each weapon (by wire index): a new one's durability (src/combat/weapons.ts) */
export const WEAPON_DUR: readonly number[] = [0, 8, 6, 10, 1, 12, 99, 4, 1, 3, 5, 0, 0, 0, 0, 9, 20, 10, 6, 15, 8, 1, 1, 15, 0];
/** most rounds that travel with a dropped gun (three boxes) and its magazine, by GUN_IDS index */
export const GUN_ROUNDS: readonly number[] = [30, 30, 9, 45];
export const GUN_MAG: readonly number[] = [5, 5, 0, 8];
/** sips in a full drink, by DROP_DRINKS index (src/sim/carry.ts SIPS) */
export const DROP_SIPS: readonly number[] = [5, 4, 4, 4, 3, 5, 4, 4, 4, 4, 6, 8, 5, 5, 4, 4, 4, 4, 4, 4, 3, 4];
/** uses left in a pocket thing (at least 1 for a tool), by POCKET_IDS index; wallet owners */
export const POCKET_USES: readonly number[] = [2, 1, 1, 1, 1, 3, 1, 1, 2, 1];
/** the wallet's POCKET_IDS index: it never lies about (dropCodeOk) */
export const WALLET_INDEX = 6;
/** most cigarettes in one dropped pack (two packs' worth); the rest stay in the dropper's pocket */
export const DROP_CIGS = 20;
/** most cigarettes a player picks up into (src/drops/sim.ts canTake) */
export const CIGS_MAX = 60;

const int = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/** A code from the fixed list. */
export function dropCodeOk(code: unknown): code is number {
  if (!int(code, 100, 699)) return false;
  const cat = Math.floor(code / 100) * 100,
    i = code - cat;
  switch (cat) {
    case CODE_WEAPON:
      return i >= 1 && i <= WEAPON_N && !NO_WEAPON.includes(i);
    case CODE_GUN:
      return i < GUN_N;
    case CODE_DRINK:
      return i < DROP_DRINKS.length;
    case CODE_CIGS:
    case CODE_SKIS:
      return i === 0;
    case CODE_POCKET:
      // never a wallet: its cash would make the ground a way to hand out money (a modified client could mint them)
      return i < POCKET_N && i !== WALLET_INDEX;
  }
  return false;
}

/** The two data numbers make sense for the code and stay within what the game hands out (the caps above). */
export function dataOk(code: number, a: unknown, b: unknown): boolean {
  const cat = Math.floor(code / 100) * 100,
    i = code - cat;
  switch (cat) {
    case CODE_WEAPON:
      return int(a, 1, WEAPON_DUR[i] ?? 0) && b === 0;
    case CODE_GUN:
      return int(a, 0, GUN_ROUNDS[i] ?? 0) && int(b, 0, Math.min(GUN_MAG[i] ?? 0, a as number));
    case CODE_DRINK:
      return int(b, 1, DROP_SIPS[i] ?? 0) && int(a, 1, b as number);
    case CODE_CIGS:
      return int(a, 1, DROP_CIGS) && b === 0;
    case CODE_POCKET:
      return int(a, 0, POCKET_USES[i] ?? 0) && b === 0;
    case CODE_SKIS:
      return int(a, 0, 1_000_000) && int(b, 0, SKI_MODEL_N - 1);
  }
  return false;
}

/**
 * The room's clamp: whole numbers past a cap come down to it (an honest client never sends more; a modified one
 * gets no more than the game would give). Null when they are not numbers that make sense for the code at all.
 */
export function clampData(code: number, a: unknown, b: unknown): [number, number] | null {
  if (!dropCodeOk(code) || !int(a, -1e9, 1e9) || !int(b, -1e9, 1e9)) return null;
  const cat = Math.floor(code / 100) * 100,
    i = code - cat;
  const c = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  let x = a,
    y = b;
  switch (cat) {
    case CODE_WEAPON:
      (x = c(a, 1, WEAPON_DUR[i])), (y = 0);
      break;
    case CODE_GUN:
      x = c(a, 0, GUN_ROUNDS[i]);
      y = c(b, 0, Math.min(GUN_MAG[i], x));
      break;
    case CODE_DRINK:
      y = c(b, 1, DROP_SIPS[i]);
      x = c(a, 1, y);
      break;
    case CODE_CIGS:
      (x = c(a, 1, DROP_CIGS)), (y = 0);
      break;
    case CODE_POCKET:
      x = c(a, 0, POCKET_USES[i]);
      y = 0;
      break;
    case CODE_SKIS:
      x = c(a, 0, 1_000_000);
      y = c(b, 0, SKI_MODEL_N - 1);
      break;
  }
  return dataOk(code, x, y) ? [x, y] : null;
}

export interface DropIn {
  nonce: number;
  code: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  a: number;
  b: number;
}

/** Validate ["m", 0, nonce, code, x, y, z, yaw, a, b] (the whole message). Null if malformed. */
export function validDrop(m: readonly unknown[]): DropIn | null {
  if (m.length !== 10 || m[1] !== OP_DROP) return null;
  const [, , nonce, code, x, y, z, yaw, a, b] = m;
  if (!int(nonce, 1, 0x7fffffff) || !dropCodeOk(code)) return null;
  const ab = clampData(code, a, b);
  if (!ab) return null;
  if (!int(x, -1e7, 1e7) || !int(y, -1e5, 1e6) || !int(z, -1e7, 1e7) || !int(yaw, 0, 4095)) return null;
  return { nonce, code, x, y, z, yaw, a: ab[0], b: ab[1] };
}

/** Validate a WireDrop as a client receives it (Welcome.drops, ["M", 0, nonce, ...]). Null if malformed. */
export function validWireDrop(v: readonly unknown[], from = 0): WireDrop | null {
  if (v.length - from !== 10) return null;
  const d = v.slice(from) as unknown[];
  if (!int(d[0], 1, 1e9) || !int(d[1], 0, 1e7) || !dropCodeOk(d[2]) || !dataOk(d[2] as number, d[7], d[8])) return null;
  if (!int(d[3], -1e7, 1e7) || !int(d[4], -1e5, 1e6) || !int(d[5], -1e7, 1e7) || !int(d[6], 0, 4095) || !int(d[9], 0, 1e9)) return null;
  return d as WireDrop;
}

// ---------------------------------------------------------------- the room's table (worker/room.ts)

/** page tokens the room keeps a drop record for, and accepted nonces per token (older ones: no longer vouched for) */
const REC_TOKENS = 32;
const REC_ACC = 8;
/** One page token's drops as this room saw them: every drop message from nonce lo up to hi was handled here. */
interface DropRec {
  lo: number;
  hi: number;
  /** the nonces in [lo, hi] the room took */
  acc: number[];
}
export interface DropSnap {
  v: number[];
  /** [token, lo, hi, ...accepted] per page token */
  k: (string | number)[][];
}

interface Stored {
  id: number;
  by: number;
  code: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  a: number;
  b: number;
  /** server ms when dropped */
  t: number;
}

export type GrabResult = { ok: true; item: WireDrop } | { ok: false; why: "gone" | "far" };

/**
 * The items lying about in one room. The server takes messages one at a time, so the first grab of an item wins
 * and every later one finds it gone: a thing is never handed out twice and never removed without a reason.
 */
export class DropTable {
  items: Stored[] = [];
  nextId = 1;
  /** bumped on every change: of several stashed copies (a socket that died with an old one), the newest wins */
  ver = 0;
  /** per page token: which drop messages this room handled (see vouch) */
  recs = new Map<string, DropRec>();

  /**
   * A drop message from page token `tok` was handled: taken or refused. A page's nonces only grow, so the record
   * covers every nonce from its first one on; anything that breaks that (a nonce out of order, an accepted nonce
   * pushed out by newer ones) narrows what the room can vouch for instead of guessing.
   */
  note(tok: string | undefined, nonce: number, took: boolean): void {
    if (!tok) return;
    let r = this.recs.get(tok);
    if (r && nonce <= r.hi) {
      this.recs.delete(tok);
      r = undefined;
    }
    if (!r) {
      if (this.recs.size >= REC_TOKENS) this.recs.delete(this.recs.keys().next().value!);
      r = { lo: nonce, hi: nonce, acc: [] };
      this.recs.set(tok, r);
    }
    r.hi = nonce;
    if (took) r.acc.push(nonce);
    while (r.acc.length > REC_ACC) r.lo = r.acc.shift()! + 1;
    this.ver++;
  }

  /**
   * What the room can vouch for about page token `tok`'s drops (Welcome.dv): [lo, hi, ...taken]. Every nonce from
   * lo on was either taken (listed) or never reached the ground here; nothing below lo, and nothing at all without
   * a record (another room, a new token, a room that lost its memory): null.
   */
  vouch(tok: string | undefined): number[] | null {
    const r = tok ? this.recs.get(tok) : undefined;
    return r ? [r.lo, r.hi, ...r.acc] : null;
  }

  /** Put a validated drop down. Returns the item and the ids cleared away to make room (oldest first). */
  add(by: number, d: DropIn, now: number, tok?: string): { item: WireDrop; removed: number[] } {
    this.note(tok, d.nonce, true);
    const removed = this.sweep(now);
    let mine = 0;
    for (const q of this.items) if (q.by === by) mine++;
    while (mine >= DROP_PER_PLAYER) {
      const i = this.items.findIndex((q) => q.by === by);
      removed.push(this.items[i].id);
      this.items.splice(i, 1);
      mine--;
    }
    while (this.items.length >= DROP_CAP) removed.push(this.items.shift()!.id);
    const s: Stored = { id: this.nextId++, by, code: d.code, x: d.x, y: d.y, z: d.z, yaw: d.yaw, a: d.a, b: d.b, t: now };
    if (this.nextId > 1e9) this.nextId = 1;
    this.items.push(s);
    this.ver++;
    return { item: wire(s, now), removed };
  }

  /** Player `by` standing at (x, z) cm (outdoors) picks up `id`. */
  grab(id: number, x: number, z: number, now: number): GrabResult {
    const i = this.items.findIndex((q) => q.id === id);
    if (i < 0 || now - this.items[i].t > DROP_HARD_MS) return { ok: false, why: "gone" };
    const q = this.items[i];
    if (Math.hypot(q.x - x, q.z - z) > GRAB_RANGE_CM) return { ok: false, why: "far" };
    this.items.splice(i, 1);
    this.ver++;
    return { ok: true, item: wire(q, now) };
  }

  /** Forget items past DROP_HARD_MS; their ids. */
  sweep(now: number): number[] {
    const out: number[] = [];
    for (let i = this.items.length - 1; i >= 0; i--)
      if (now - this.items[i].t > DROP_HARD_MS) {
        out.push(this.items[i].id);
        this.items.splice(i, 1);
      }
    if (out.length) this.ver++;
    return out;
  }

  list(now: number): WireDrop[] {
    return this.items.map((q) => wire(q, now));
  }

  /** Anything worth keeping through hibernation: items or drop records. */
  get empty(): boolean {
    return !this.items.length && !this.recs.size;
  }

  /** For a hibernating room's socket attachment: [ver, nextId, ...each item's 10 fields] and the drop records. */
  snapshot(): DropSnap {
    const v = [this.ver, this.nextId];
    for (const q of this.items) v.push(q.id, q.by, q.code, q.x, q.y, q.z, q.yaw, q.a, q.b, q.t);
    const k: (string | number)[][] = [];
    for (const [t, r] of this.recs) k.push([t, r.lo, r.hi, ...r.acc]);
    return { v, k };
  }

  restore(snap: unknown): void {
    const v = (snap as DropSnap | null)?.v;
    if (!Array.isArray(v) || !int(v[0], 0, 2 ** 31) || !int(v[1], 1, 1e9)) return;
    this.ver = v[0];
    this.nextId = v[1];
    this.items = [];
    for (let i = 2; i + 10 <= v.length && this.items.length < DROP_CAP; i += 10) {
      const [id, by, code, x, y, z, yaw, a, b, t] = v.slice(i, i + 10) as number[];
      if (!int(id, 1, 1e9) || !dropCodeOk(code) || !dataOk(code, a, b) || typeof t !== "number") continue;
      this.items.push({ id, by, code, x, y, z, yaw, a, b, t });
    }
    this.recs.clear();
    const k = (snap as DropSnap).k;
    if (Array.isArray(k))
      for (const e of k.slice(-REC_TOKENS)) {
        if (!Array.isArray(e) || typeof e[0] !== "string" || !e.slice(1).every((n) => int(n, 1, 0x7fffffff))) continue;
        const [lo, hi, ...acc] = e.slice(1) as number[];
        if (lo !== undefined && hi !== undefined && lo <= hi) this.recs.set(e[0], { lo, hi, acc: acc.slice(-REC_ACC) });
      }
  }

  /**
   * A room waking from hibernation: restore the newest stashed copy among the live (joined) sockets' attachments.
   * A replaced or reaped socket (id 0) may still be listed with an old copy; it never counts. Returns the index of the
   * attachment restored from (the holder), or -1.
   */
  wake(atts: readonly ({ id?: number; dp?: unknown } | null | undefined)[]): number {
    let best = -1,
      bv = -1;
    for (let i = 0; i < atts.length; i++) {
      const a = atts[i];
      const v = (a?.dp as DropSnap | undefined)?.v;
      if (!a || !((a.id ?? 0) > 0) || !Array.isArray(v) || !int(v[0], 0, 2 ** 31)) continue;
      if (v[0] > bv) (bv = v[0]), (best = i);
    }
    if (best >= 0) this.restore(atts[best]!.dp);
    return best;
  }
}

const wire = (q: Stored, now: number): WireDrop => [q.id, q.by, q.code, q.x, q.y, q.z, q.yaw, q.a, q.b, Math.max(0, now - q.t)];
