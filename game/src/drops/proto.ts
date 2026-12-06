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
 *   Welcome.drops                                the items lying about when you join
 */

/** [id, dropper, code, x, y, z, yaw, a, b, ageMs] */
export type WireDrop = [number, number, number, number, number, number, number, number, number, number];
export const DROP_TAG = "m";
export const DROP_TAG_S = "M";
export const OP_DROP = 0;
export const OP_GRAB = 1;
export const OP_GONE = 1;
export const OP_REFUSED = 2;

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
/** a stolen pair of skis (a = its item id, b = 1 for a snowboard) */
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
/** most cigarettes in a dropped pack, rounds with a dropped gun */
export const CIGS_MAX = 60;
export const ROUNDS_MAX = 400;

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
      return i < POCKET_N;
  }
  return false;
}

/** The two data numbers make sense for the code: durability, rounds / loaded, sips / size, cigarettes, uses / wallet owner, skis id / board. */
export function dataOk(code: number, a: unknown, b: unknown): boolean {
  switch (Math.floor(code / 100) * 100) {
    case CODE_WEAPON:
      return int(a, 1, 99) && b === 0;
    case CODE_GUN:
      return int(a, 0, ROUNDS_MAX) && int(b, 0, 30);
    case CODE_DRINK:
      return int(b, 1, 20) && int(a, 1, b as number);
    case CODE_CIGS:
      return int(a, 1, CIGS_MAX) && b === 0;
    case CODE_POCKET:
      return int(a, 0, 9) && int(b, 0, 15);
    case CODE_SKIS:
      return int(a, 0, 1_000_000) && int(b, 0, 1);
  }
  return false;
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
  if (!int(nonce, 1, 0x7fffffff) || !dropCodeOk(code) || !dataOk(code, a, b)) return null;
  if (!int(x, -1e7, 1e7) || !int(y, -1e5, 1e6) || !int(z, -1e7, 1e7) || !int(yaw, 0, 4095)) return null;
  return { nonce, code, x, y, z, yaw, a: a as number, b: b as number };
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

  /** Put a validated drop down. Returns the item and the ids cleared away to make room (oldest first). */
  add(by: number, d: DropIn, now: number): { item: WireDrop; removed: number[] } {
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
    return { item: wire(s, now), removed };
  }

  /** Player `by` standing at (x, z) cm (outdoors) picks up `id`. */
  grab(id: number, x: number, z: number, now: number): GrabResult {
    const i = this.items.findIndex((q) => q.id === id);
    if (i < 0 || now - this.items[i].t > DROP_HARD_MS) return { ok: false, why: "gone" };
    const q = this.items[i];
    if (Math.hypot(q.x - x, q.z - z) > GRAB_RANGE_CM) return { ok: false, why: "far" };
    this.items.splice(i, 1);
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
    return out;
  }

  list(now: number): WireDrop[] {
    return this.items.map((q) => wire(q, now));
  }

  /** Plain numbers for a hibernating room to keep in a socket attachment ([nextId, ...each item's 10 fields]). */
  snapshot(): number[] {
    const out = [this.nextId];
    for (const q of this.items) out.push(q.id, q.by, q.code, q.x, q.y, q.z, q.yaw, q.a, q.b, q.t);
    return out;
  }

  restore(v: unknown): void {
    if (!Array.isArray(v) || !int(v[0], 1, 1e9)) return;
    this.nextId = v[0];
    this.items = [];
    for (let i = 1; i + 10 <= v.length && this.items.length < DROP_CAP; i += 10) {
      const [id, by, code, x, y, z, yaw, a, b, t] = v.slice(i, i + 10) as number[];
      if (!int(id, 1, 1e9) || !dropCodeOk(code) || !dataOk(code, a, b) || typeof t !== "number") continue;
      this.items.push({ id, by, code, x, y, z, yaw, a, b, t });
    }
  }
}

const wire = (q: Stored, now: number): WireDrop => [q.id, q.by, q.code, q.x, q.y, q.z, q.yaw, q.a, q.b, Math.max(0, now - q.t)];
