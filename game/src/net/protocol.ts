/**
 * Multiplayer wire protocol, shared by the browser client (src/net) and the Cloudflare Worker /
 * Durable Object (worker/). Pure TS: no DOM, no three.js, no Workers APIs.
 *
 * Transport: one WebSocket per player to  GET /api/ws?room=<room>  (JSON text frames).
 * Every message is a JSON array whose first element is a one-letter tag. The literal text frame
 * "ping" is answered with "pong" by the Durable Object's auto-response (does not wake it up).
 *
 * Client -> server
 *   ["h", PROTO, nick, look]                 hello (must be first)
 *   ["s", ...WireState]                      local player state (<= 15/s, client sends ~10/s while moving)
 *   ["c", text]                              chat line (<= 1/s, burst 3)
 *   ["n", nick]                              rename
 *   ["x", targetId, kind]                    I punched (0) / haymakered (1) / shoved (2) that player (<= 3/s)
 *   ["x", targetId, 3|4, kmh]                I ran that player over with my vehicle (3) / skied into them (4)
 *   ["x", targetId, 0|1|2|5, weapon]         … swung (0/1) / threw (5 = HIT_THROW) an improvised weapon at them: weapon = index in
 *                                            src/combat/weapons.ts WEAPON_IDS + 1 (0 = fists; <= WEAPON_MAX)
 *   ["x", targetId, 6, weapon]               (guns) shot that player (HIT_SHOT; weapon GUN_MIN..WEAPON_MAX; <= SHOT_RANGE_CM)
 *   ["b", weapon, yawMrad, pitchMrad]        (guns) I fired a gun (weapon GUN_MIN..WEAPON_MAX; <= 1 per SHOT_MIN_MS; outdoors)
 *   ["r", targetId]                          I'm going through that (knocked-down) player's pockets (<= 1 per 3 s)
 *   ["g", robberId, euros]                   victim's answer to "R": hand over euros (0..ROB_MAX, only within ROB_ANSWER_MS)
 *   ["p", x, z, label]                       "meet here" ping (cm, near my last state; label <= 40 chars; 1 per 20 s)
 *   ["q", op, questId, data]                 quest / co-op party message (src/quests): op in QUEST_OPS, questId [a-z0-9_]{1,24},
 *                                            data = array of <= 8 ints / short strings (validQuest); 3/s, burst 6
 *   ["k", ...WireParked]                     (netsync) a parked car (world prop id) I knocked moved / stopped (validParked;
 *                                            near my last state; PARK_RATE/s). Sent on change, <= 10/s per car
 * Server -> client
 *   ["w", Welcome]                           you joined: your id/nick + roster + chat history
 *   ["f", nextRoom]                          room full, try nextRoom (socket then closes)
 *   ["j", id, nick, look]                    player joined
 *   ["l", id]                                player left
 *   ["S", serverMs, [[id, ageMs, ...WireState], ...]]   state batch (~10 Hz, only changed players)
 *   ["c", id, nick, text, ts]                chat line (also echoed to the sender)
 *   ["n", id, nick]                          player renamed
 *   ["e", code, text]                        error / notice (rate limit, bad nick…)
 *   ["X", attackerId, targetId, kind, ax, az]  a player hit another (ax/az = attacker position, cm; kinds 3/4 add kmh,
 *                                            swings 0/1 and throws 5 add the weapon index); the
 *                                            target applies the knock, everyone else draws the POW
 *   ["B", id, weapon, ax, az, yawMrad, pitchMrad]  (guns) a player fired (not echoed to the sender; ax/az = their position, cm):
 *                                            muzzle flash + bang on the other screens; old clients ignore it
 *   ["R", robberId, nick]                    (to the target only) someone is robbing you while you're down
 *   ["G", victimId, nick, euros]             (to the robber only) the victim's wallet contribution
 *   ["P", id, nick, x, z, label, ts]         a player dropped a "meet here" ping (also echoed to the sender);
 *                                            old clients ignore unknown tags, so PROTO stays 1
 *   ["K", id, ...WireParked]                 (netsync) a relayed parked-car pose (not echoed to the sender); the room keeps
 *                                            the latest resting pose per car and hands them to joiners in Welcome.parked
 *   ["Q", id, nick, op, questId, data]       a relayed quest message (also echoed to the sender); clients work out the
 *                                            co-op quest state themselves from these + the players' states
 */

export const PROTO = 1;
export const DEFAULT_ROOM = "sirkka-1";
export const ROOM_CAP = 40;
export const MAX_MSG_BYTES = 1024;
export const CHAT_MAX = 200;
export const CHAT_HISTORY = 30;
export const NICK_MIN = 2;
export const NICK_MAX = 16;
/** Server batch period (ms). */
export const BATCH_MS = 100;

/** Player modes on the wire (index). Unknown sim modes map to 0. */
export const MODES = ["walk", "ski", "lift", "inside", "crashed", "drive", "ride"] as const;
export const VEHICLES = ["car", "van", "taxi", "pickup", "police", "snowmobile", "kicksled", "snowcat"] as const;

/** Bit flags in WireState.flags */
export const F = {
  grounded: 1,
  tuck: 2,
  plough: 4,
  hasSkis: 8,
  /** on a chair lift / gondola (seated) rather than a surface lift */
  seated: 16,
  gondola: 32,
  /** crashed and getting up */
  gettingUp: 64,
  board: 128,
  // inside an interior (interior != ""): seated reuses bit 16, plus one-shot activity bits
  dance: 256,
  sing: 512,
  sleep: 1024,
  plunge: 2048,
  /** double-poling (mode "ski" outdoors only; reuses the indoor-only dance bit, so no server change is needed) */
  pole: 256,
  cup: 4096,
  // brawling (outdoors): 2-bit swing code (1 punch, 2 haymaker, 3 shove) and knocked down
  // (crash) mode "drive" outdoors only (reuse the indoor-only sing/sleep/plunge bits; no server change):
  // 2-bit damage bucket (0 <25, 1 <60, 2 <100, 3 wrecked) and "rolled over / tumbling"
  carDmgA: 512,
  carDmgB: 1024,
  carFlip: 2048,
  swingA: 8192,
  swingB: 16384,
  down: 32768,
} as const;

/**
 * Emotes (src/player/emotes.ts): emote id 1..EMOTE_MAX in flags bits 20..23 (0 = none). Bits 16..19: held
 * improvised weapon (src/combat/weapons.ts weaponToBits: 1..13 carried (11..13 guns), 14..15 mid-throw, 0 = none). Old servers clamp flags to 16 bits (the emote is simply not shown); old clients
 * ignore the bits.
 */
export const EMOTE_SHIFT = 20;
export const EMOTE_MASK = 0xf << EMOTE_SHIFT;
export const EMOTE_MAX = 9; // 9 = (pee) wire-only, src/player/emotes.ts PEE_EMOTE
/** Highest valid WireState.flags value. */
export const FLAGS_MAX = 0x1ffffff; // bit 24: mid-throw (src/combat/weapons.ts THROW_BIT)

export const SWING_KINDS = ["punch", "haymaker", "shove"] as const;
/** Max attacker-target distance (cm) the server accepts for a hit, generous for lag. */
export const HIT_RANGE_CM = 700;
/** Hit kinds beyond the swings: run over by a vehicle (attacker mode "drive"), skied into (attacker "ski"/"crashed"). */
export const HIT_CAR = 3;
export const HIT_SKI = 4;
/** A thrown snowball / bottle (weapon index in m[3]); generous range: it flies. */
export const HIT_THROW = 5;
export const THROW_RANGE_CM = 3500;
/** Improvised weapons on the wire: 0 = fists, 1..WEAPON_MAX (src/combat/weapons.ts WEAPON_IDS order). */
export const WEAPON_MAX = 14;
/** (guns, src/player/guns.ts) wire indices GUN_MIN..WEAPON_MAX are guns (rifle, shotgun, flare pistol, pistol). */
export const GUN_MIN = 11;
/** A gunshot hit ["x", target, HIT_SHOT, weapon] (weapon must be a gun): long range, capped. */
export const HIT_SHOT = 6;
export const SHOT_RANGE_CM = 16_000;
/** Shots fired ["b", weapon, yawMrad, pitchMrad] (relayed as "B" to everyone else; min interval per player). */
export const SHOT_MIN_MS = 250;
/** Robbing a knocked-down player: max distance, max euros, how long the victim has to answer, min interval. */
export const ROB_RANGE_CM = 400;
export const ROB_MAX = 50;
export const ROB_ANSWER_MS = 10_000;
export const ROB_MIN_MS = 3_000;
/** Max distance (cm) for a vehicle hit (the car is big and fast, states are 10 Hz). */
export const CAR_HIT_RANGE_CM = 900;
/** "Meet here" pings: max label length, min interval per player, max distance from the sender's state (cm, venue doors / lag). */
export const PING_LABEL_MAX = 40;
export const PING_MIN_MS = 20_000;
export const PING_RANGE_CM = 30_000;

/** Co-op quest messages (src/quests/coop.ts): data[0] is always the group's host id. */
export const QUEST_OPS = ["open", "roster", "join", "leave", "done", "pass", "mark", "prog"] as const;
export type QuestOp = (typeof QUEST_OPS)[number];
export type QuestData = (number | string)[];
export const QUEST_RATE = 3;
export const QUEST_BURST = 6;

/** Validate a quest message payload (op, questId, data). Null if malformed. */
export function validQuest(op: unknown, qid: unknown, data: unknown): { op: QuestOp; qid: string; data: QuestData } | null {
  if (typeof op !== "string" || !(QUEST_OPS as readonly string[]).includes(op)) return null;
  if (typeof qid !== "string" || !/^[a-z0-9_]{1,24}$/.test(qid)) return null;
  if (!Array.isArray(data) || data.length > 8) return null;
  const out: QuestData = [];
  for (const v of data) {
    if (typeof v === "number") {
      if (!Number.isFinite(v)) return null;
      out.push(Math.max(-1e7, Math.min(1e7, Math.round(v))));
    } else if (typeof v === "string") {
      if (v.length > 32 || !/^[\w:.\-]*$/.test(v)) return null;
      out.push(v);
    } else return null;
  }
  return { op: op as QuestOp, qid, data: out };
}

/**
 * [x, y, z, yaw, mode, speed, intox, flags, steer, veh, vcol, interior]
 * x/y/z in cm (ints), yaw 0..4095 (12-bit turn), speed cm/s, intox 0..100, steer -100..100,
 * veh = VEHICLES index + 1 (0 = none), vcol = 0xRRGGBB, interior = interior id or "".
 * When interior != "", x/y/z/yaw are in that interior's LOCAL frame (src/interiors: deterministic per id),
 * mode is "inside" and flags may carry F.seated / F.dance / F.sing / F.sleep / F.plunge / F.cup.
 * mode "ride" = passenger in another player's vehicle: veh = 0, vcol = rideCode(driverId, seat), x/y/z = own seat
 * (receivers draw the passenger at the driver's car instead; old clients fall back to a walker at the seat).
 */
export type WireState = [number, number, number, number, number, number, number, number, number, number, number, string];
export const STATE_LEN = 12;

/** [jacket, pants, hat, scarf, gear (0xRRGGBB), skin index 0..6, hatType 0..2] */
export type WireLook = [number, number, number, number, number, number, number];

export interface Welcome {
  id: number;
  nick: string;
  room: string;
  cap: number;
  players: { id: number; nick: string; look: WireLook; s: WireState | null }[];
  chat: [string, string, number][];
  /** (netsync) latest resting poses of parked cars other players knocked about (optional: old servers omit it) */
  parked?: WireParked[];
}

// ---------------------------------------------------------------- (netsync) parked cars knocked about

/**
 * [propId, x, z, yaw, damage, dent, roll, pitch, flags]: a parked car (world takeable prop id, src/world/props.ts)
 * that a player's car shoved. x/z cm, yaw 0..4095, damage 0..200, dent = 4 crumple zones 0..100 packed base 101
 * (front + rear*101 + left*101^2 + right*101^3), roll/pitch centiradians (flipped only), flags = PK.*  plus bumper
 * states (2 bits each, front << 8, rear << 10).
 */
export type WireParked = [number, number, number, number, number, number, number, number, number];
export const PARKED_LEN = 9;
export const PK = { moving: 1, alarm: 2, flip: 4, airbag: 8, cracked: 16 } as const;
/** Max distance (cm) between the sender's last state and the car (it may have driven on a bit). */
export const PARK_RANGE_CM = 30_000;
/** Parked-car messages per second per player (burst 2x). */
export const PARK_RATE = 15;
/** How many resting car poses a room remembers for joiners. */
export const PARK_KEEP = 96;

/** Validate a parked-car payload (the array after the tag). Null if malformed. */
export function validParked(a: unknown[], from = 0): WireParked | null {
  if (a.length - from !== PARKED_LEN) return null;
  const lim: [number, number][] = [[0, 100_000], [-1e7, 1e7], [-1e7, 1e7], [0, 4095], [0, 200], [0, 101 ** 4 - 1], [-700, 700], [-700, 700], [0, 0xfff]];
  const out: number[] = [];
  for (let i = 0; i < PARKED_LEN; i++) {
    const v = a[from + i];
    if (!isInt(v, lim[i][0], lim[i][1])) return null;
    out.push(v);
  }
  return out as WireParked;
}

// ---------------------------------------------------------------- validation helpers (both sides)

const NICK_CHAR = /[\p{L}\p{N}_.\-]/u;
const BAD_CHARS = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu;

/** Keep only allowed nickname characters and clip to NICK_MAX. May return "" (too short). */
export function cleanNick(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let out = "";
  for (const ch of raw.normalize("NFC")) {
    if (NICK_CHAR.test(ch)) out += ch;
    if ([...out].length >= NICK_MAX) break;
  }
  return [...out].length >= NICK_MIN ? out : "";
}

/** Strip control/format chars, collapse whitespace, clip to CHAT_MAX code points. */
export function cleanChat(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.slice(0, CHAT_MAX * 4).normalize("NFC").replace(BAD_CHARS, "").replace(/\s+/g, " ").trim();
  const cps = [...s];
  return cps.length > CHAT_MAX ? cps.slice(0, CHAT_MAX).join("") : s;
}

export function cleanRoom(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.toLowerCase().trim();
  return /^[a-z0-9][a-z0-9-]{0,31}$/.test(s) ? s : "";
}

/** "sirkka-1" -> "sirkka-2", "party" -> "party-2" */
export function nextRoom(room: string): string {
  const m = /^(.*)-(\d{1,4})$/.exec(room);
  return m ? `${m[1]}-${Number(m[2]) + 1}` : `${room.slice(0, 29)}-2`;
}

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

export function validLook(v: unknown): WireLook | null {
  if (!Array.isArray(v) || v.length !== 7) return null;
  for (let i = 0; i < 5; i++) if (!isInt(v[i], 0, 0xffffff)) return null;
  if (!isInt(v[5], 0, 6) || !isInt(v[6], 0, 2)) return null;
  return v.slice() as WireLook;
}

const clampInt = (v: unknown, lo: number, hi: number): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0;
  return n < lo ? lo : n > hi ? hi : n;
};

/** Drop an out-of-range emote id from the flags. */
const emoteSafe = (f: number): number => (((f & EMOTE_MASK) >>> EMOTE_SHIFT) > EMOTE_MAX ? f & ~EMOTE_MASK : f);

/** Validate + clamp a state payload (the array after the "s" tag). Null if malformed. */
export function validState(a: unknown[], from = 0): WireState | null {
  if (a.length - from !== STATE_LEN) return null;
  for (let i = 0; i < STATE_LEN - 1; i++) if (typeof a[from + i] !== "number" || !Number.isFinite(a[from + i])) return null;
  const interior = a[from + 11];
  if (typeof interior !== "string" || interior.length > 40 || (interior && !/^[\w:.\-]+$/.test(interior))) return null;
  return [
    clampInt(a[from], -1e7, 1e7),
    clampInt(a[from + 1], -1e5, 1e6),
    clampInt(a[from + 2], -1e7, 1e7),
    clampInt(a[from + 3], 0, 4095),
    clampInt(a[from + 4], 0, MODES.length - 1),
    clampInt(a[from + 5], 0, 30000),
    clampInt(a[from + 6], 0, 100),
    emoteSafe(clampInt(a[from + 7], 0, FLAGS_MAX)),
    clampInt(a[from + 8], -100, 100),
    clampInt(a[from + 9], 0, VEHICLES.length),
    clampInt(a[from + 10], 0, 0xffffff),
    interior,
  ];
}

/** Passenger packing in WireState.vcol while mode is "ride": driver id and seat 1..3. */
export const rideCode = (driver: number, seat: number): number => driver * 4 + (seat & 3);
export const rideDriver = (vcol: number): number => vcol >> 2;
export const rideSeat = (vcol: number): number => vcol & 3;

export const yawToWire = (yaw: number): number => {
  const t = yaw / (Math.PI * 2);
  return Math.round((t - Math.floor(t)) * 4096) & 4095;
};
export const wireToYaw = (q: number): number => (q / 4096) * Math.PI * 2;
