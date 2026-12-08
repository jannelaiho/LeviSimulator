/**
 * Multiplayer wire protocol, shared by the browser client (src/net) and the Cloudflare Worker /
 * Durable Object (worker/). Pure TS: no DOM, no three.js, no Workers APIs.
 *
 * Transport: one WebSocket per player to  GET /api/ws?room=<room>  (JSON text frames).
 * Every message is a JSON array whose first element is a one-letter tag. The literal text frame
 * "ping" is answered with "pong" by the Durable Object's auto-response (does not wake it up).
 *
 * Client -> server
 *   ["h", PROTO, nick, look, session?, info?, fx?] hello (must be first); (stats) info = [touch, phone, gfx, build] (worker/stats.ts); (loot) fx = capability bits (FX_LOOT)
 *   ["s", ...WireState]                      local player state (<= 15/s, client sends ~10/s while moving)
 *   ["c", text]                              chat line (<= 1/s, burst 3)
 *   ["n", nick]                              rename
 *   ["o", look]                              (profiles) my outfit changed (validLook; <= 1 per LOOK_MIN_MS)
 *   ["x", targetId, kind]                    I punched (0) / haymakered (1) / shoved (2) that player (<= 3/s)
 *   ["x", targetId, 3|4, kmh]                I ran that player over with my vehicle (3) / skied into them (4)
 *   ["x", targetId, 0|1|2|5, weapon]         … swung (0/1) / threw (5 = HIT_THROW) an improvised weapon at them: weapon = index in
 *                                            src/combat/weapons.ts WEAPON_IDS + 1 (0 = fists; <= WEAPON_MAX)
 *   ["x", targetId, 6, weapon]               (guns) shot that player (HIT_SHOT; weapon GUN_MIN..WEAPON_MAX; <= SHOT_RANGE_CM)
 *   ["b", weapon, yawMrad, pitchMrad]        (guns) I fired a gun (weapon GUN_MIN..WEAPON_MAX; <= 1 per SHOT_MIN_MS; outdoors)
 *   ["t", item, x, y, z, vx, vy, vz]         (throw) I threw what I carried (validThrown: item code, launch point in cm near my
 *                                            last state (interior-local inside), velocity cm/s; <= 1 per THROWN_MIN_MS)
 *   ["r", targetId]                          I'm going through that (knocked-down) player's pockets (<= 1 per 3 s)
 *   ["g", robberId, euros]                   victim's answer to "R": hand over euros (0..ROB_MAX, only within ROB_ANSWER_MS)
 *   ["p", x, z, label]                       "meet here" ping (cm, near my last state; label <= 40 chars; 1 per 20 s)
 *   ["q", op, questId, data]                 quest / co-op party message (src/quests): op in QUEST_OPS, questId [a-z0-9_]{1,24},
 *                                            data = array of <= 8 ints / short strings (validQuest); 3/s, burst 6
 *   ["k", ...WireParked]                     (netsync) a parked car (world prop id) I knocked moved / stopped (validParked;
 *                                            near my last state; PARK_RATE/s). Sent on change, <= 10/s per car
 *   ["m", op, …]                             a thing dropped for others / picked up (src/drops/proto.ts; only with FX_DROPS)
 * Server -> client
 *   ["w", Welcome]                           you joined: your id/nick + roster + chat history
 *   ["f", nextRoom]                          room full, try nextRoom (socket then closes)
 *   ["j", id, nick, look]                    player joined
 *   ["l", id]                                player left
 *   ["S", serverMs, [[id, ageMs, ...WireState], ...]]   state batch (~10 Hz, only changed players)
 *   ["c", id, nick, text, ts]                chat line (also echoed to the sender)
 *   ["n", id, nick]                          player renamed
 *   ["O", id, look]                          (profiles) a player changed outfit (not echoed; old clients ignore it)
 *   ["e", code, text]                        error / notice (rate limit, bad nick…)
 *   ["X", attackerId, targetId, kind, ax, az]  a player hit another (ax/az = attacker position, cm; kinds 3/4 add kmh,
 *                                            swings 0/1 and throws 5 add the weapon index); the
 *                                            target applies the knock, everyone else draws the POW
 *   ["T", id, item, x, y, z, vx, vy, vz]     (throw) a player threw something (not echoed): others fly the same thing
 *                                            (no hits: the thrower's client resolves those through "x" HIT_THROW)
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
 *   ["M", op, …]                             a dropped thing lies there / is gone / was refused (src/drops/proto.ts; FX_DROPS only)
 */

export const PROTO = 1;
/** (profiles) min ms between outfit updates ("o") */
export const LOOK_MIN_MS = 1500;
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
  /** (mpsync) inside an interior only: being carried out by the bouncer (reuses the lift-only gondola bit) */
  carried: 32,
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
  /** outdoors on foot: sitting in a village hot tub (reuses the indoor plunge bit; old clients ignore it) */
  bathing: 2048,
  // brawling (outdoors): 2-bit swing code (1 punch, 2 haymaker, 3 shove) and knocked down
  // (crash) mode "drive" outdoors only (reuse the indoor-only sing/sleep/plunge bits; no server change):
  // 2-bit damage bucket (0 <25, 1 <60, 2 <100, 3 wrecked) and "rolled over / tumbling"
  carDmgA: 512,
  carDmgB: 1024,
  carFlip: 2048,
  swingA: 8192,
  swingB: 16384,
  down: 32768,
  /** Drive-only AI taxi marker; reuses the ski-plough bit, which old clients do not read in drive mode. */
  taxiRide: 4,
} as const;

export const aiTaxiOnWire = (kind: (typeof VEHICLES)[number], flags: number): boolean => kind === "taxi" && (flags & F.taxiRide) !== 0;

/**
 * Emotes (src/player/emotes.ts): emote id 1..EMOTE_MAX in flags bits 20..23 (0 = none). Bits 16..19: held
 * improvised weapon (src/combat/weapons.ts weaponToBits: 1..13 carried (11..13 guns), 14..15 mid-throw, 0 = none). Old servers clamp flags to 16 bits (the emote is simply not shown); old clients
 * ignore the bits.
 */
export const EMOTE_SHIFT = 20;
export const EMOTE_MASK = 0xf << EMOTE_SHIFT;
export const EMOTE_MAX = 14; // (tours) 13 = driving a dog sled, 14 = passenger in a sleigh / on a cargo sled (src/tours/pose.ts; old servers strip them: plain standing pose); 9 = (pee) wire-only, src/player/emotes.ts PEE_EMOTE; 10 = (police) cuffed, CUFF_EMOTE (old servers strip it: no pose, harmless); (conga) 11 = in a conga line, 12 = leading one (CONGA_EMOTE / CONGA_HEAD_EMOTE)
/** Highest valid WireState.flags value. */
export const FLAGS_MAX = 0x3fffffff; // bit 24: mid-throw (src/combat/weapons.ts THROW_BIT); (loot) bits 25..28 found weapon, bit 29 headlamp

// ---------------------------------------------------------------- (loot) found weapons + headlamp on the wire

/**
 * (loot) Capability bits: the client lists them in its hello (["h", …, info, fx]), the server in Welcome.fx. A client
 * uses the extended fields below only when the server announced FX_LOOT (an older server clamps flags to 0x1ffffff,
 * which would turn every bit on). An older client ignores them: it never reads flags bits 25+, the 8th element of "X",
 * and the server sends it the look-alike code in "T".
 *
 *   flags bits 16..19  held weapon, wire index 1..WEAPON_MAX: a found weapon sends its look-alike (LOOT_ALIAS) here
 *   flags bits 25..28  (loot) the found weapon itself: 1..LOOT_N = full weapon index WEAPON_MAX + n; only valid with
 *                      its look-alike in bits 16..19 (lootFlagsSafe clears anything else)
 *   flags bit 29       (loot) headlamp on
 *   ["x", target, kind, weapon, full?]   a swing / throw with a found weapon: weapon = look-alike, full = its full
 *                      index (WEAPON_MAX < full <= WEAPON_FULL_MAX); relayed as ["X", …, weapon, full]
 *   ["t", item, …]     item = full index for a found thing (codes WEAPON_MAX+1..WEAPON_FULL_MAX, under 30 = glass);
 *                      the server sends the look-alike code to clients without FX_LOOT
 */
export const FX_LOOT = 1;
/**
 * Capability bit: understands things dropped for others to pick up (src/drops/proto.ts: "m" / "M", Welcome.drops).
 * A client sends "m" only to a server that announced it; a server sends "M" only to a client that announced it.
 */
export const FX_DROPS = 2;
/** Client and server support balanced player robbery amounts. */
export const FX_ROBBERY = 4;
/** every capability bit this server understands (Welcome.fx) */
export const SERVER_FX = FX_LOOT | FX_DROPS | FX_ROBBERY;
/** A hello's capability bits as the server keeps them: bits it does not know are dropped (an old client sends FX_LOOT or none). */
export const helloFx = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) ? v & SERVER_FX : 0);
export const supportsBalancedRobbery = (fx: number): boolean => !!(fx & FX_ROBBERY);
export const LOOT_EXT_SHIFT = 25;
export const LOOT_EXT_MASK = 0xf << LOOT_EXT_SHIFT;
export const LAMP_BIT = 1 << 29;
/** found weapons after the pistol (src/loot/defs.ts LOOT_WEAPON_IDS order) */
export const LOOT_N = 10;
export const WEAPON_FULL_MAX = 14 + LOOT_N;
/**
 * Look-alike wire index per found weapon (src/loot/defs.ts LOOT_WIRE; tests/lootWire check they agree): hockey -> pole,
 * pan -> shovel, pike -> fish, log -> bottle, cone -> baguette, auger -> chair, mug / ice / pebble -> snowball, slingshot
 * -> baguette.
 */
export const LOOT_ALIAS: readonly number[] = [1, 3, 5, 4, 7, 9, 8, 8, 7, 8];
/** Wire-safe index for a full weapon index (found weapons -> their look-alike; 0 if unknown). */
export const weaponWire = (full: number): number => (full >= 0 && full <= WEAPON_MAX ? full : (LOOT_ALIAS[full - WEAPON_MAX - 1] ?? 0));
/** The full index a ["X"] / ["T"] carries, given the old field and the optional extension (falls back to the old one). */
export const weaponFull = (wire: number, ext: unknown): number =>
  typeof ext === "number" && Number.isInteger(ext) && ext > WEAPON_MAX && ext <= WEAPON_FULL_MAX && weaponWire(ext) === wire ? ext : wire;
/** (loot) flags sanity: a found weapon only on top of its own look-alike (else the extension is dropped). */
export function lootFlagsSafe(f: number): number {
  const ext = (f & LOOT_EXT_MASK) >>> LOOT_EXT_SHIFT;
  if (!ext) return f;
  const base = (f >>> 16) & 0xf;
  return ext <= LOOT_N && LOOT_ALIAS[ext - 1] === base ? f : f & ~LOOT_EXT_MASK;
}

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
/** (throw) thrown things ["t", item, x, y, z, vx, vy, vz] (src/player/throwables.ts): item codes 1..THROWN_ITEM_MAX
 *  (weapon indices, 30 = glass, 31 = can), launch point within THROWN_RANGE_CM of the sender's last state, speed capped. */
export const THROWN_MIN_MS = 250;
export const THROWN_ITEM_MAX = 31;
export const THROWN_RANGE_CM = 600;
export const THROWN_SPEED_CM = 3000;
/** (throw) indoors a thrown thing may hit a player across the room (HIT_THROW between two players in the same interior) */
export const INDOOR_THROW_RANGE_CM = 1800;
/** (throw) Validate a thrown-thing payload (the array after the tag): [item, x, y, z, vx, vy, vz] ints. Null if malformed. */
export function validThrown(a: unknown[], from = 0): number[] | null {
  if (a.length - from !== 7) return null;
  const out: number[] = [];
  for (let i = 0; i < 7; i++) {
    const v = a[from + i];
    const lim = i === 0 ? [1, THROWN_ITEM_MAX] : i < 4 ? [-1e7, 1e7] : [-THROWN_SPEED_CM, THROWN_SPEED_CM];
    if (!isInt(v, lim[0], lim[1])) return null;
    out.push(v as number);
  }
  return out;
}
/** Robbing a knocked-down player: max distance, max euros, how long the victim has to answer, min interval. */
export const ROB_RANGE_CM = 400;
/** The server applies this to old victim clients too; new clients only send less to an older server. */
export const ROB_MAX = 15;
export const ROB_LOOT_SHARE = 0.1;
export const ROB_ANSWER_MS = 10_000;
export const ROB_MIN_MS = 3_000;

/** Cash a current client hands over from a player's balance after a successful robbery. */
export function robberyAmount(balance: number): number {
  if (!Number.isFinite(balance) || balance <= 0) return 0;
  return Math.min(ROB_MAX, Math.floor(balance * ROB_LOOT_SHARE));
}

/** Clamp a victim reply for mixed-version play, including old clients that still offer up to €50. */
export function robberyWireAmount(amount: number): number {
  return Math.max(0, Math.min(ROB_MAX, Math.round(amount)));
}

/** Max distance (cm) for a vehicle hit (the car is big and fast, states are 10 Hz). */
export const CAR_HIT_RANGE_CM = 900;
/** "Meet here" pings: max label length, min interval per player, max distance from the sender's state (cm, venue doors / lag). */
export const PING_LABEL_MAX = 40;
export const PING_MIN_MS = 20_000;
export const PING_RANGE_CM = 30_000;

/**
 * A "meet here" ping is about where its sender is: within PING_RANGE_CM of their last state, or, inside a building
 * (that state is in the interior's own coordinates), of where they last stood outdoors, which is that building's
 * door. The server knows no doors, so a sender it has not seen outdoors on this connection (one who joined or
 * reloaded indoors) is let through inside as it always was, rather than have an honest ping vanish while their
 * client says it was sent. The message itself is unchanged.
 */
export function pingInRange(s: WireState | null, lastOut: readonly [number, number] | null | undefined, x: number, z: number): boolean {
  if (!s) return false;
  if (!s[11]) return Math.hypot(s[0] - x, s[2] - z) <= PING_RANGE_CM;
  return !lastOut || Math.hypot(lastOut[0] - x, lastOut[1] - z) <= PING_RANGE_CM;
}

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
      if (v.length > 32 || !/^[\w:.-]*$/.test(v)) return null;
      out.push(v);
    } else return null;
  }
  return { op: op as QuestOp, qid, data: out };
}

// ---------------------------------------------------------------- (shotski) shot ski over the quest relay

/**
 * (shotski) Shot ski rounds ride on the quest relay ("q" / "Q") with questId "shotski" (old clients ignore unknown
 * quest ids, so no new tag and PROTO stays 1). data[0] is always the host (the buyer):
 *   open   [host, run, xCm, zCm, yaw4096, slots, interior]   host: a ski is out at the row centre (resent while gathering)
 *   join   [host, run, slot]                                 a player asks for a slot
 *   roster [host, run, who0..who5]                           host: slot owners (player id, 0 NPC, -1 empty)
 *   prog   [host, run, npcOutcomes]                          host: the 3-2-1 countdown starts now (2 bits per NPC slot)
 *   mark   [host, run, slot, offsetMs]                       a participant's Space timing (9999 = never pressed)
 *   leave  [host, run]                                       host: the round is over / cancelled; others: left
 */
export const SHOTSKI_QID = "shotski";
export const SHOTSKI_RANGE_CM = 1500;
/**
 * Server-side check of a shotski message on top of validQuest. `sender` = the sender's id, `s` = their last state
 * (positions must be next to the sender, in the same interior frame; only the host may open / roster / prog).
 */
export function validShotski(op: string, data: QuestData, sender: number, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => typeof data[i] === "number" && (data[i] as number) >= lo && (data[i] as number) <= hi;
  if (!n(0, 1, 1e7) || !n(1, 0, 1e7)) return false;
  const host = data[0] === sender;
  switch (op) {
    case "open":
      if (!host || !s || data.length !== 7 || !n(2, -1e7, 1e7) || !n(3, -1e7, 1e7) || !n(4, 0, 4095) || !n(5, 4, 6) || typeof data[6] !== "string")
        return false;
      return data[6] === s[11] && Math.hypot((data[2] as number) - s[0], (data[3] as number) - s[2]) <= SHOTSKI_RANGE_CM;
    case "join":
      return !host && data.length === 3 && n(2, 0, 5);
    case "roster":
      if (!host || data.length < 6) return false;
      for (let i = 2; i < data.length; i++) if (!n(i, -1, 1e7)) return false;
      return true;
    case "prog":
      return host && data.length === 3 && n(2, 0, 0xfff);
    case "mark":
      return data.length === 4 && n(2, 0, 5) && n(3, -9999, 9999);
    case "leave":
      return data.length === 2;
  }
  return false;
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

/** [jacket, pants, hat, scarf, gear (0xRRGGBB), skin index 0..15, hatType 0..2]
 *  (profiles) + optional [hair 0xRRGGBB, feat bits, height 0..255, build 0..255, accent 0xRRGGBB] (src/profiles/look.ts) */
export type WireLook = [number, number, number, number, number, number, number, number?, number?, number?, number?, number?];

export interface Welcome {
  id: number;
  nick: string;
  room: string;
  cap: number;
  players: { id: number; nick: string; look: WireLook; s: WireState | null }[];
  /** [nick, text, server send time ms]. (chatts) the time may be missing in old stored history: show no stamp then */
  chat: [string, string, number?][];
  /** (netsync) latest resting poses of parked cars other players knocked about (optional: old servers omit it) */
  parked?: WireParked[];
  /** (clock) server Date.now() when sent: seeds the client's server-clock estimate so the shared world clock (src/net/worldClock.ts) is right from the first frame. Optional: old servers omit it */
  t?: number;
  /** (loot) server capability bits (FX_LOOT); old servers omit it */
  fx?: number;
  /** things lying about for anyone to pick up (src/drops/proto.ts); only to clients with FX_DROPS, old servers omit it */
  drops?: import("../drops/proto").WireDrop[];
  /** what the room vouches for about this page's drops, [lo, hi, ...taken] (src/drops/proto.ts DropTable.vouch); only to clients with FX_DROPS, absent when it cannot say */
  dv?: number[];
  /** this connection's Frostagram feed token (src/net/feedProto.ts readFeedToken); only to this player; old servers omit it */
  ft?: string;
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
/** (carfix) taken: a player is driving this prop car (pose = where they got in), so others hide the parked copy; the
 *  next pose without it (where they left it) shows it again. Bits 5..7 were free and validParked allows them. */
export const PK = { moving: 1, alarm: 2, flip: 4, airbag: 8, cracked: 16, taken: 32 } as const;
/** A car left behind by its last driver is a resting parked pose again. */
export function releaseParked(p: WireParked): WireParked {
  const out = [...p] as WireParked;
  out[8] &= ~PK.taken;
  return out;
}
/** Max distance (cm) between the sender's last state and the car (it may have driven on a bit). */
export const PARK_RANGE_CM = 30_000;
/** Parked-car messages per second per player (burst 2x). */
export const PARK_RATE = 15;
/** How many resting car poses a room remembers for joiners. */
export const PARK_KEEP = 96;

/** Validate a parked-car payload (the array after the tag). Null if malformed. */
export function validParked(a: unknown[], from = 0): WireParked | null {
  if (a.length - from !== PARKED_LEN) return null;
  const lim: [number, number][] = [
    [0, 100_000],
    [-1e7, 1e7],
    [-1e7, 1e7],
    [0, 4095],
    [0, 200],
    [0, 101 ** 4 - 1],
    [-700, 700],
    [-700, 700],
    [0, 0xfff],
  ];
  const out: number[] = [];
  for (let i = 0; i < PARKED_LEN; i++) {
    const v = a[from + i];
    if (!isInt(v, lim[i][0], lim[i][1])) return null;
    out.push(v);
  }
  return out as WireParked;
}

// ---------------------------------------------------------------- validation helpers (both sides)

const NICK_CHAR = /[\p{L}\p{N}_.-]/u;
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
  const s = raw
    .slice(0, CHAT_MAX * 4)
    .normalize("NFC")
    .replace(BAD_CHARS, "")
    .replace(/\s+/g, " ")
    .trim();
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
  if (!Array.isArray(v) || (v.length !== 7 && v.length !== 12)) return null; // (profiles) 12 = with the character extras
  for (let i = 0; i < 5; i++) if (!isInt(v[i], 0, 0xffffff)) return null;
  if (!isInt(v[5], 0, 15) || !isInt(v[6], 0, 2)) return null;
  if (v.length === 12 && !(isInt(v[7], 0, 0xffffff) && isInt(v[8], 0, 0xffffff) && isInt(v[9], 0, 255) && isInt(v[10], 0, 255) && isInt(v[11], 0, 0xffffff)))
    return null;
  return v.slice() as WireLook;
}

const clampInt = (v: unknown, lo: number, hi: number): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0;
  return n < lo ? lo : n > hi ? hi : n;
};

/** Drop an out-of-range emote id from the flags. */
const emoteSafe = (f: number): number => ((f & EMOTE_MASK) >>> EMOTE_SHIFT > EMOTE_MAX ? f & ~EMOTE_MASK : f);

/**
 * (xc) Cross-country skiing on the wire: in mode "ski" (no vehicle) WireState.vcol is otherwise unused, so it carries
 * XC_TAG | skate << 22 | technique (bits 0..2, src/sim/xc.ts XT) | stroke period in cs (bits 8..15) | sink 0..15
 * (bits 16..19). Old clients ignore it (they draw downhill skis); the server clears anything malformed (xcSafe).
 */
export const XC_TAG = 1 << 23;
export const XC_SKATE = 1 << 22;
export const XC_TECH_MAX = 7;
export const xcToWire = (tech: number, skate: boolean, period: number, sink: number): number =>
  XC_TAG |
  (skate ? XC_SKATE : 0) |
  Math.max(0, Math.min(XC_TECH_MAX, tech | 0)) |
  (Math.max(0, Math.min(255, Math.round(period * 100))) << 8) |
  (Math.max(0, Math.min(15, Math.round(sink * 15))) << 16);
export const xcFromWire = (v: number): { tech: number; skate: boolean; period: number; sink: number } | null =>
  v & XC_TAG ? { tech: v & 7, skate: (v & XC_SKATE) !== 0, period: ((v >> 8) & 255) / 100, sink: ((v >> 16) & 15) / 15 } : null;
/** (xc) vcol sanity: an XC code only in mode "ski" with no vehicle, no stray bits, period >= 0.2 s */
export function xcSafe(mode: number, veh: number, vcol: number): number {
  if (!(vcol & XC_TAG)) return vcol;
  if (veh !== 0) return vcol; // (carfix) in a vehicle vcol is the paint 0xRRGGBB: bit 23 is just a bright red channel
  if (MODES[mode] !== "ski") return 0;
  if (vcol & ~(XC_TAG | XC_SKATE | 0xfffff) || (vcol & 0xf8) !== 0) return 0; // bits 3..7 and 20..21 unused
  if (((vcol >> 8) & 255) < 20) return 0;
  return vcol;
}

/** Validate + clamp a state payload (the array after the "s" tag). Null if malformed. */
export function validState(a: unknown[], from = 0): WireState | null {
  if (a.length - from !== STATE_LEN) return null;
  for (let i = 0; i < STATE_LEN - 1; i++) if (typeof a[from + i] !== "number" || !Number.isFinite(a[from + i])) return null;
  const interior = a[from + 11];
  if (typeof interior !== "string" || interior.length > 40 || (interior && !/^[\w:.-]+$/.test(interior))) return null;
  return [
    clampInt(a[from], -1e7, 1e7),
    clampInt(a[from + 1], -1e5, 1e6),
    clampInt(a[from + 2], -1e7, 1e7),
    clampInt(a[from + 3], 0, 4095),
    clampInt(a[from + 4], 0, MODES.length - 1),
    clampInt(a[from + 5], 0, 30000),
    clampInt(a[from + 6], 0, 100),
    lootFlagsSafe(emoteSafe(clampInt(a[from + 7], 0, FLAGS_MAX))), // (loot)
    clampInt(a[from + 8], -100, 100),
    clampInt(a[from + 9], 0, VEHICLES.length),
    xcSafe(clampInt(a[from + 4], 0, MODES.length - 1), clampInt(a[from + 9], 0, VEHICLES.length), clampInt(a[from + 10], 0, 0xffffff)), // (xc) XC code in ski mode
    interior,
  ];
}

/** Passenger packing in WireState.vcol while mode is "ride": driver id and seat 1..3. */
export const rideCode = (driver: number, seat: number): number => driver * 4 + (seat & 3);
export const rideDriver = (vcol: number): number => vcol >> 2;
export const rideSeat = (vcol: number): number => vcol & 3;

/**
 * (ride) Riding a reindeer (src/player/reindeerRide.ts): mode "walk", veh 0, outdoors, and WireState.vcol (otherwise
 * unused there) = MOUNT_TAG | reindeer size 0..15 (bits 0..3, scale 0.7 + n * 0.025) | herd tint 0..7 (bits 4..6) |
 * bucking (bit 7) | head down grazing (bit 8). Bits 20..23 = 0101: never an XC code (bit 23), so today's servers pass it
 * through unchanged (validState / xcSafe); old clients ignore it and draw a runner. speed / steer / yaw are the
 * reindeer's. No worker change.
 */
export const MOUNT_TAG = 0x500000;
export const MOUNT_TAG_MASK = 0xf00000;
// (join) vcol tag 0x100000 (bits 20..23 = 0001) is taken by src/bus/wire.ts JOIN_TAG: a bus / tour-coach passenger,
// a lit torch, a sparkler, lying in the snow (mode "walk" / "ski", only when no other code is set). Never bit 23: no
// worker change. Reserved so far: 0x100000 join, 0x500000 ride, 0x600000 sled, 0x700000 climb; 0x200000-0x400000 free.
// (sled) vcol tag 0x600000 (bits 20..23 = 0110) is taken by the sled hill: riding a sled (mode "ski", F.seated) /
// carrying one (mode "walk"). Layout in src/sledhill/wire.ts. Like MOUNT_TAG it never sets bit 23: no worker change.
export const mountToWire = (scale: number, tint: number, buck: boolean, graze: boolean, hop = false): number =>
  MOUNT_TAG | Math.max(0, Math.min(15, Math.round((scale - 0.7) / 0.025))) | ((tint & 7) << 4) | (buck ? 128 : 0) | (graze ? 256 : 0) | (hop ? 512 : 0); // (ride) bit 9: jumping a fence / bank
export const mountFromWire = (v: number): { scale: number; tint: number; buck: boolean; graze: boolean; hop: boolean } | null =>
  (v & MOUNT_TAG_MASK) === MOUNT_TAG
    ? { scale: 0.7 + (v & 15) * 0.025, tint: (v >> 4) & 7, buck: (v & 128) !== 0, graze: (v & 256) !== 0, hop: (v & 512) !== 0 }
    : null;

export const yawToWire = (yaw: number): number => {
  const t = yaw / (Math.PI * 2);
  return Math.round((t - Math.floor(t)) * 4096) & 4095;
};
export const wireToYaw = (q: number): number => (q / 4096) * Math.PI * 2;

// ---------------------------------------------------------------- (social) "do it together" invitations (src/social)
/**
 * (social) Client -> server
 *   ["v", to, act, x, z, interior, label, need]  invite player `to` (0 = everyone else in the room) to an activity:
 *                                            act [a-z]{2,12} (src/social ACTS; unknown ones are shown generically so new
 *                                            activities need no server change), x/z = meeting point (cm, world; within
 *                                            INVITE_RANGE_CM of the sender unless they're inside), interior id or "",
 *                                            label <= INVITE_LABEL_MAX, need = more players wanted 0..9.
 *                                            One per INVITE_MIN_MS; room-wide one per INVITE_ALL_MS; same invitee one per INVITE_PAIR_MS.
 *   ["y", inviterId, ok]                     answer an invite (1 = on my way, 0 = no thanks), once, within INVITE_TTL_MS
 *   ["u", act]                               withdraw my open invites for act (slots filled / activity over); <= 1 per s
 * (social) Server -> client (old clients ignore unknown tags, so PROTO stays 1)
 *   ["V", fromId, nick, act, x, z, interior, label, need]   relayed invite (not echoed to the sender)
 *   ["Y", fromId, nick, ok]                  (to the inviter only) the invitee's answer
 *   ["U", fromId, act]                       (to players holding an invite from fromId) that invite is withdrawn
 */
export const INVITE_MIN_MS = 8_000;
export const INVITE_ALL_MS = 45_000;
export const INVITE_PAIR_MS = 30_000;
export const INVITE_TTL_MS = 90_000;
export const INVITE_LABEL_MAX = 40;
export const INVITE_RANGE_CM = 300_000;

export interface WireInvite {
  to: number;
  act: string;
  x: number;
  z: number;
  interior: string;
  label: string;
  need: number;
}

/** (social) Validate an invite payload (the array after the "v" / "V…nick" prefix, starting at `from`). Null if malformed. */
export function validInvite(a: unknown[], from = 1): WireInvite | null {
  if (a.length - from !== 7) return null;
  const [to, act, x, z, interior, label, need] = a.slice(from);
  if (!isInt(to, 0, 1e6) || typeof act !== "string" || !/^[a-z]{2,12}$/.test(act)) return null;
  if (!isInt(x, -400_000, 400_000) || !isInt(z, -400_000, 400_000) || !isInt(need, 0, 9)) return null;
  if (typeof interior !== "string" || interior.length > 40 || (interior && !/^[\w:.-]+$/.test(interior))) return null;
  if (typeof label !== "string") return null;
  return { to, act, x, z, interior, label: [...cleanChat(label)].slice(0, INVITE_LABEL_MAX).join(""), need };
}

// ---------------------------------------------------------------- (pee) snow writing over the quest relay
/**
 * (pee) Snow writing + distance contest ride on the quest relay ("q" / "Q") with questId "pee" (old clients ignore
 * unknown quest ids, old servers relay it as a plain quest message; PROTO stays 1). Sender outdoors on foot, peeing
 * (PEE_EMOTE_WIRE in its state flags now or within PEE_GRACE_MS), positions within PEE_RANGE_CM of its last state:
 *   mark [xCm, zCm, pts…]          stroke points around (x, z): 1..6 strings of 3-char points (PEE_ALPHABET, base 64:
 *                                  9 bits dx + 9 bits dz, 2 cm steps, offset 256), <= 30 chars each
 *   done [xCm, zCm, reachCm, artCm] finished: furthest reach (contest) and metres written
 */
export const PEE_QID = "pee";
export const PEE_EMOTE_WIRE = 9;
export const PEE_GRACE_MS = 2500;
export const PEE_RANGE_CM = 400;
export const PEE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
/** points per stroke string (3 chars each) */
export const PEE_PTS_PER_STR = 10;

/** (pee) Server-side check of a pee message on top of validQuest. `recent` = the sender is / was just peeing. */
export function validPee(op: string, data: QuestData, s: WireState | null, recent: boolean): boolean {
  if (!s || s[11] || s[4] !== 0 || !recent) return false;
  const n = (i: number, lo: number, hi: number) => typeof data[i] === "number" && (data[i] as number) >= lo && (data[i] as number) <= hi;
  if (!n(0, -1e7, 1e7) || !n(1, -1e7, 1e7) || Math.hypot((data[0] as number) - s[0], (data[1] as number) - s[2]) > PEE_RANGE_CM) return false;
  if (op === "mark") {
    if (data.length < 3) return false;
    for (let i = 2; i < data.length; i++) {
      const v = data[i];
      if (typeof v !== "string" || v.length < 3 || v.length > PEE_PTS_PER_STR * 3 || v.length % 3 || !/^[A-Za-z0-9_-]+$/.test(v)) return false;
    }
    return true;
  }
  if (op === "done") return data.length === 4 && n(2, 0, 300) && n(3, 0, 100_000);
  return false;
}

/**
 * (hunt) Hunting kills on the quest relay (qid HUNT_QID; old servers relay it as a plain quest message, PROTO stays 1):
 *   mark [xCm, zCm, kind]   I killed a small forest animal there (kind = index in src/npc/forestLife.ts ANIMAL_KINDS,
 *                           0..HUNT_KINDS-1), within HUNT_RANGE_CM of my last state, outdoors. Others near it see it drop.
 */
export const HUNT_QID = "hunt";
export const HUNT_KINDS = 10;
export const HUNT_RANGE_CM = 20000;
/** (hunt) Server-side check of a hunt message on top of validQuest. */
export function validHunt(op: string, data: QuestData, s: WireState | null): boolean {
  if (!s || s[11] || op !== "mark" || data.length !== 3) return false;
  const n = (i: number, lo: number, hi: number) =>
    typeof data[i] === "number" && Number.isInteger(data[i]) && (data[i] as number) >= lo && (data[i] as number) <= hi;
  if (!n(0, -1e7, 1e7) || !n(1, -1e7, 1e7) || !n(2, 0, HUNT_KINDS - 1)) return false;
  return Math.hypot((data[0] as number) - s[0], (data[1] as number) - s[2]) <= HUNT_RANGE_CM;
}

// ---------------------------------------------------------------- (tours) other players' tours over the quest relay

/**
 * (tours) A rider tells the room where the NPCs of their tour are (src/tours/remote.ts), questId "tours":
 *   prog  [10..15, guideS, guideV, tail0S, tail0V, tail1S, tail1V]   snowmobile safari convoy (dm along the loop, cm/s)
 *   prog  [40, sled]                                                 at the lake shore on an aurora hunt
 *   leave [code]                                                     that tour is over
 * Nothing is stored; servers without this check relay it all the same (validQuest), clients ignore what they don't know.
 */
export const TOURS_QID = "tours";
/** (tours) Server-side check of a tours message on top of validQuest: outdoors, known shape, sane numbers. */
export function validTours(op: string, data: QuestData, s: WireState | null): boolean {
  if (!s || s[11]) return false;
  const n = (i: number, lo: number, hi: number) =>
    typeof data[i] === "number" && Number.isInteger(data[i]) && (data[i] as number) >= lo && (data[i] as number) <= hi;
  if (op === "leave") return data.length === 1 && (n(0, 10, 15) || n(0, 40, 40));
  if (op !== "prog") return false;
  if (n(0, 40, 40)) return data.length === 2 && n(1, 0, 1);
  if (!n(0, 10, 15) || data.length !== 7) return false;
  for (let i = 0; i < 3; i++) if (!n(1 + i * 2, -2000, 50000) || !n(2 + i * 2, 0, 2000)) return false;
  return true;
}

/** (pee) stroke point (dx, dz metres from the message origin) <-> 3 chars; null if out of range */
export function peeEncode(dx: number, dz: number): string | null {
  const ix = Math.round(dx * 50) + 256,
    iz = Math.round(dz * 50) + 256;
  if (ix < 0 || ix > 511 || iz < 0 || iz > 511) return null;
  const v = (ix << 9) | iz;
  const A = PEE_ALPHABET;
  return A[(v >> 12) & 63] + A[(v >> 6) & 63] + A[v & 63];
}
export function peeDecode(str: string, out: number[]): void {
  for (let i = 0; i + 2 < str.length; i += 3) {
    const a = PEE_ALPHABET.indexOf(str[i]),
      b = PEE_ALPHABET.indexOf(str[i + 1]),
      c = PEE_ALPHABET.indexOf(str[i + 2]);
    if (a < 0 || b < 0 || c < 0) continue;
    const v = (a << 12) | (b << 6) | c;
    out.push(((v >> 9) - 256) / 50, ((v & 511) - 256) / 50);
  }
}

// ---------------------------------------------------------------- (conga) player conga lines over the quest relay
/**
 * (conga) Player-led conga lines (src/player/conga.ts) ride on the quest relay ("q" / "Q") with questId
 * "congaline" (not "conga": that id is the co-op quest in src/quests/coop.ts). data[0] is always the head (leader):
 *   roster [head, run, m1..m6]   head: the player members in line order (resent every few s while leading = heartbeat)
 *   join   [head, run]           a player asks to join at the tail (the head checks the distance and the cap)
 *   leave  [head, run]           a member left / the head ended the line
 * NPC followers are cosmetic and local to the head's client. Members steer themselves along the head's path.
 */
export const CONGA_QID = "congaline";
export const CONGA_MAX_PLAYERS = 6;
/** (conga) Server-side check of a conga message on top of validQuest: on foot / indoors, host-only roster. */
export function validConga(op: string, data: QuestData, sender: number, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => typeof data[i] === "number" && (data[i] as number) >= lo && (data[i] as number) <= hi;
  if (!s || !n(0, 1, 1e7) || !n(1, 0, 1e7)) return false;
  if (op !== "leave" && s[4] !== 0 && s[4] !== 3) return false; // walk / inside only (a leave always goes through)
  const host = data[0] === sender;
  switch (op) {
    case "roster": {
      if (!host || data.length > 2 + CONGA_MAX_PLAYERS) return false;
      for (let i = 2; i < data.length; i++) if (!n(i, 1, 1e7) || data[i] === sender || data.indexOf(data[i]) !== i) return false;
      return true;
    }
    case "join":
      return !host && data.length === 2;
    case "leave":
      return data.length === 2;
  }
  return false;
}
