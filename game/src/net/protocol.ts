/**
 * Multiplayer wire protocol, shared by the browser client (src/net) and the Cloudflare Worker /
 * Durable Object (worker/). Pure TS: no DOM, no three.js, no Workers APIs.
 *
 * Transport: one WebSocket per player to  GET /api/ws?room=<room>  (JSON text frames).
 * Every message is a JSON array whose first element is a one-letter tag. The literal text frame
 * "ping" is answered with "pong" by the Durable Object's auto-response (does not wake it up).
 *
 * Client -> server
 *   ["h", PROTO, nick, look, session?, info?, fx?] hello (must be first); info = [touch, phone, gfx, build, optOut?] (optOut 1 = the owner's device, not counted; worker/stats.ts); fx = capability bits (FX_LOOT)
 *   ["h", PROTO, nick, look, null, info, fx, HELLO_WATCH]  a webcam watcher's hello (src/webcams): it gets the welcome and every
 *                                            broadcast, and nobody hears of it ("j" / "l", the roster, the count). After it a watcher
 *                                            sends only "c" (relayed with its nick marked by WATCH_MARK) and "v"; the room drops the rest
 *   ["v", camId]                             (watcher) the camera I am watching now (validCamId; <= 4/s)
 *   ["s", ...WireState]                      local player state (<= 15/s, client sends ~10/s while moving)
 *   ["c", text]                              chat line (<= 1/s, burst 3)
 *   ["n", nick]                              rename
 *   ["o", look]                              my outfit changed (validLook; <= 1 per LOOK_MIN_MS)
 *   ["x", targetId, kind]                    I punched (0) / haymakered (1) / shoved (2) that player (<= 3/s)
 *   ["x", targetId, 3|4, kmh]                I ran that player over with my vehicle (3) / skied into them (4)
 *   ["x", targetId, 0|1|2|5, weapon]         … swung (0/1) / threw (5 = HIT_THROW) an improvised weapon at them: weapon = index in
 *                                            src/combat/weapons.ts WEAPON_IDS + 1 (0 = fists; <= WEAPON_MAX)
 *   ["x", targetId, 6, weapon]               shot that player (HIT_SHOT; weapon GUN_MIN..WEAPON_MAX; <= SHOT_RANGE_CM)
 *   ["b", weapon, yawMrad, pitchMrad]        I fired a gun (weapon GUN_MIN..WEAPON_MAX; <= 1 per SHOT_MIN_MS; outdoors)
 *   ["t", item, x, y, z, vx, vy, vz]         I threw what I carried (validThrown: item code, launch point in cm near my
 *                                            last state (interior-local inside), velocity cm/s; <= 1 per THROWN_MIN_MS)
 *   ["r", targetId]                          I'm going through that (knocked-down) player's pockets (<= 1 per 3 s)
 *   ["g", robberId, euros]                   victim's answer to "R": hand over euros (0..ROB_MAX, only within ROB_ANSWER_MS)
 *   ["p", x, z, label]                       "meet here" ping (cm, near my last state; label <= 40 chars; 1 per 20 s)
 *   ["q", op, questId, data]                 quest / co-op party message (src/quests): op in QUEST_OPS, questId [a-z0-9_]{1,24},
 *                                            data = array of <= 8 ints / short strings (validQuest); 3/s, burst 6
 *   ["k", ...WireParked]                     a parked car (world prop id) I knocked moved / stopped (validParked;
 *                                            near my last state, or put at rest anywhere when I am near where the
 *                                            room has it; PARK_RATE/s). Sent on change, <= 10/s per car
 *   ["m", op, …]                             a thing dropped for others / picked up (src/drops/proto.ts; only with FX_DROPS)
 *   ["l", entry, …]                          village NPCs I own right now (validNpcEntries; only with FX_NPCS)
 *   ["w", ["s", …], ["l", …]]                both of one frame, handled one after the other (only with FX_PAIR)
 * Server -> client
 *   ["w", Welcome]                           you joined: your id/nick + roster + chat history
 *   ["f", nextRoom]                          room full, try nextRoom (socket then closes); sent before or after the hello
 *   ["j", id, nick, look]                    player joined
 *   ["l", id]                                player left
 *   ["S", serverMs, [[id, ageMs, ...WireState], ...]]   state batch (only changed players; ~10 Hz, in a small room one for each state as it arrives)
 *   ["c", id, nick, text, ts]                chat line (also echoed to the sender)
 *   ["n", id, nick]                          player renamed
 *   ["O", id, look]                          a player changed outfit (not echoed; old clients ignore it)
 *   ["e", code, text]                        error / notice (rate limit, bad nick…)
 *   ["X", attackerId, targetId, kind, ax, az]  a player hit another (ax/az = attacker position, cm; kinds 3/4 add kmh,
 *                                            swings 0/1 and throws 5 add the weapon index); the
 *                                            target applies the knock, everyone else draws the POW
 *   ["T", id, item, x, y, z, vx, vy, vz]     a player threw something (not echoed): others fly the same thing
 *                                            (no hits: the thrower's client resolves those through "x" HIT_THROW)
 *   ["B", id, weapon, ax, az, yawMrad, pitchMrad]  a player fired (not echoed to the sender; ax/az = their position, cm):
 *                                            muzzle flash + bang on the other screens; old clients ignore it
 *   ["R", robberId, nick]                    (to the target only) someone is robbing you while you're down
 *   ["G", victimId, nick, euros]             (to the robber only) the victim's wallet contribution
 *   ["P", id, nick, x, z, label, ts]         a player dropped a "meet here" ping (also echoed to the sender);
 *                                            old clients ignore unknown tags, so PROTO stays 1
 *   ["K", id, ...WireParked]                 a relayed parked-car pose (back to the sender only, with id 0, when
 *                                            it may have crossed another player's); the room keeps the latest
 *                                            resting pose per car and hands them to joiners in Welcome.parked
 *   ["Q", id, nick, op, questId, data]       a relayed quest message (also echoed to the sender); clients work out the
 *                                            co-op quest state themselves from these + the players' states
 *   ["M", op, …]                             a dropped thing lies there / is gone / was refused (src/drops/proto.ts; FX_DROPS only)
 *   ["L", id, serverMs, entry, …]            a player's NPCs (not echoed; only to clients that announced FX_NPCS)
 *   ["W", {camId: viewers, …}]               (to watchers only) how many watchers are on each camera; sent on a change, at most
 *                                            once a second, and with every watcher's welcome
 *   ["E", watchers]                          (only with FX_AUDIENCE, to players) how many webcam watchers hear this room; sent
 *                                            when one comes or goes. Welcome.wt is the count on joining, missing for none
 */
import { place } from "../place/index.ts";
import { badName } from "./badNames.ts";
import { isInt } from "./checks.ts";

export const PROTO = 1;
/** the 8th element of a hello: this connection only watches (src/webcams). An older server ignores it and shows a player with no state. */
export const HELLO_WATCH = 1;
export const WATCH_MARK = " 📷";
export const validCamId = (v: unknown): string | null => (typeof v === "string" && /^[a-z][a-zA-Z]{0,15}$/.test(v) ? v : null);
export const LOOK_MIN_MS = 1500;
export const DEFAULT_ROOM = place.defaultRoom;
export const ROOM_CAP = 40;
export const MAX_MSG_BYTES = 1024;
export const CHAT_MAX = 200;
export const CHAT_HISTORY = 30;
export const NICK_MIN = 2;
export const NICK_MAX = 16;
export const BATCH_MS = 100;

export const MODES = ["walk", "ski", "lift", "inside", "crashed", "drive", "ride"] as const;
export const VEHICLES = ["car", "van", "taxi", "pickup", "police", "snowmobile", "kicksled", "snowcat"] as const;

export const F = {
  grounded: 1,
  tuck: 2,
  plough: 4,
  hasSkis: 8,
  seated: 16,
  gondola: 32,
  carried: 32,
  /** Ride-only: this passenger yields a shared seat to whoever sat there first (seatRuns.ts). Reuses a bit that old clients read only on a lift and indoors. */
  seatByTime: 32,
  gettingUp: 64,
  board: 128,
  dance: 256,
  sing: 512,
  sleep: 1024,
  plunge: 2048,
  pole: 256,
  cup: 4096,
  bathing: 2048,
  carDmgA: 512,
  carDmgB: 1024,
  carFlip: 2048,
  swingA: 8192,
  swingB: 16384,
  down: 32768,
  /** Drive-only AI taxi marker; reuses the ski-plough bit, which old clients do not read in drive mode. */
  taxiRide: 4,
  /** Lift-only: this rider hurries the lift by their own key; reuses the tuck bit, which old clients do not read on a lift. */
  hurriesLift: 2,
} as const;

/**
 * A walker in a hot tub: bathing shares bit 11 with the outdoor fight move code (combat/moves.ts moveBits), so a
 * kick sets it too. The sender sets bathing only on a hot tub seat, always with F.seated, which a kick never sets.
 */
export const bathingOnWire = (mode: string | undefined, flags: number): boolean =>
  mode === "walk" && (flags & (F.bathing | F.seated)) === (F.bathing | F.seated);

export const aiTaxiOnWire = (kind: (typeof VEHICLES)[number], flags: number): boolean => kind === "taxi" && (flags & F.taxiRide) !== 0;

export const EMOTE_SHIFT = 20;
export const EMOTE_MASK = 0xf << EMOTE_SHIFT;
export const EMOTE_MAX = 15; // 15 = playing a minigame (mölkky, ice fishing; GAME_EMOTE; old servers strip it: plain standing pose); 13 = driving a dog sled, 14 = passenger in a sleigh / on a cargo sled (places/levi/content/tours/pose.ts; old servers strip them: plain standing pose); 9 = (pee) wire-only, src/player/emotes.ts PEE_EMOTE; 10 = (police) cuffed, CUFF_EMOTE (old servers strip it: no pose, harmless); (conga) 11 = in a conga line, 12 = leading one (CONGA_EMOTE / CONGA_HEAD_EMOTE)
/**
 * Emote ids above EMOTE_MAX (the four-bit field is full): flags bit 30 means "second page", the id is then 16 plus the
 * field (src/player/emotes.ts emoteFromBits). Sent only to a server that announced FX_EMOTE_EXT; an older one clamps
 * flags to 0x3fffffff, which would turn every bit on. A client older than the second page never reads the
 * bit and shows the first-page emote with the same field: none for 16, a wave for 17 (src/fishnet/pose.ts NET_EMOTE), a dance for 19 (BUSK_EMOTE, a busking player), a shrug for 22 (src/coldspot/pose.ts COLD_EMOTE).
 */
export const EMOTE_EXT_BIT = 1 << 30;
export const FLAGS_MAX = 0x7fffffff;
/**
 * Pose ids from POSE_FIRST up (the flags hold only 0..31): the optional 13th element of WireState, sent only to a server
 * that announced FX_POSES; an older one refuses a state that long. An older client never reads it and shows a plain
 * player, because the flags then carry no emote. In the game the id sits above the 32 bits that `flags & BIT` reads
 * (withPose), so one number still says everything; the result of a bitwise operation has lost the id.
 */
export const POSE_FIRST = 32;
export const POSE_LAST = 255;
const POSE_STEP = 2 ** 32;
export const withPose = (flags: number, pose: number): number => flags + pose * POSE_STEP;
export const poseOf = (flags: number): number => Math.trunc(flags / POSE_STEP);
export const withoutExtEmote = (flags: number): number => (flags & EMOTE_EXT_BIT ? flags & ~(EMOTE_EXT_BIT | EMOTE_MASK) : flags);

/**
 * Capability bits: the client lists them in its hello (["h", …, info, fx]), the server in Welcome.fx. A client
 * uses the extended fields below only when the server announced FX_LOOT (an older server clamps flags to 0x1ffffff,
 * which would turn every bit on). An older client ignores them: it never reads flags bits 25+, the 8th element of "X",
 * and the server sends it the look-alike code in "T".
 *
 *   flags bits 16..19  held weapon, wire index 1..WEAPON_MAX: a found weapon sends its look-alike (LOOT_ALIAS) here
 *   flags bit 24       throwing the held weapon; with a gun in bits 16..19: aiming it (every server passes the bit on, and
 *                      an older client ignores it, since a gun cannot be thrown)
 *   flags bits 25..28  the found weapon itself: 1..LOOT_N = full weapon index WEAPON_MAX + n; only valid with
 *                      its look-alike in bits 16..19 (lootFlagsSafe clears anything else)
 *   flags bit 29       headlamp on
 *   ["x", target, kind, weapon, full?]   a swing / throw with a found weapon: weapon = look-alike, full = its full
 *                      index (WEAPON_MAX < full <= WEAPON_FULL_MAX); relayed as ["X", …, weapon, full]
 *   ["t", item, …]     item = full index for a found thing (codes WEAPON_MAX+1..WEAPON_FULL_MAX, under 30 = glass);
 *                      the server sends the look-alike code to clients without FX_LOOT
 *                      item = the rifle (THROW_AIM): nothing flies; v is the direction of my clicked throw, whose
 *                      flight the receiver draws from my state (older clients ignore it)
 */
export const FX_LOOT = 1;
export const FX_DROPS = 2;
export const FX_ROBBERY = 4;
/** the server relays a webcam watcher's chat (an older one drops it) */
export const FX_WATCH_CHAT = 8;
/** the server relays NPC poses ("l" / "L"): a client sends them only to a server that announced this, which relays them only to clients that did */
export const FX_NPCS = 16;
/** the server takes the larger "l" (NPC_ENTRIES_MAX entries in up to NPC_MSG_MAX bytes) and the van kind; an older one strikes them */
export const FX_CROWD = 32;
/** the client understands group phone calls ("invite" / "join"); the server announces it too, and only invites players who have it */
export const FX_GROUPCALL = 64;
/** the server takes the bear kind in "l" (needs FX_NPCS); an older one clamps the kind to a take entry, so a client sends bears only after the server announced this bit */
export const FX_BEARS = 128;
/** the server takes flags bit 30 (EMOTE_EXT_BIT); a client sends it only after the server announced this */
export const FX_EMOTE_EXT = 256;
/** the server takes the skier kind in "l" (needs FX_NPCS and FX_CROWD); an older one clamps the kind, so a client sends skiers only after the server announced this bit */
export const FX_SKIERS = 512;
/** the server takes the animal kind in "l" (needs FX_NPCS and FX_CROWD); a client sends forest animals only after the server announced this bit */
export const FX_ANIMALS = 1024;
/** the server takes the hunter kind in "l" (needs FX_NPCS and FX_CROWD); a client sends hunting parties only after the server announced this bit */
export const FX_HUNTERS = 2048;
/** the server takes the say kind in "l" (needs FX_NPCS and FX_CROWD); a client sends street-encounter lines only after the server announced this bit */
export const FX_TALK = 4096;
/** the server tells its players how many webcam watchers hear them ("E"); a client sends its state less often in an empty room only after the server announced this bit */
export const FX_AUDIENCE = 8192;
/** the server takes the list of players an invite to everyone leaves out; an older one strikes it, so a client sends the list only after the server announced this bit */
export const FX_INVITE_EXCEPT = 16384;
/** the server takes the pick-up and put-down hand moves; an older one drops them, so a client sends them only after the server announced this bit */
export const FX_BEND = 32768;
/** the server takes the pose id after a state (POSE_FIRST); an older one strikes the whole state, so a client sends the id only after the server announced this bit */
export const FX_POSES = 65536;
/** the server takes a state and the NPC poses of the same frame in one message (PAIR); an older one strikes it, so a client joins them only after the server announced this bit */
export const FX_PAIR = 131072;
export const SERVER_FX =
  FX_LOOT |
  FX_DROPS |
  FX_ROBBERY |
  FX_WATCH_CHAT |
  FX_NPCS |
  FX_CROWD |
  FX_GROUPCALL |
  FX_BEARS |
  FX_EMOTE_EXT |
  FX_SKIERS |
  FX_ANIMALS |
  FX_HUNTERS |
  FX_TALK |
  FX_AUDIENCE |
  FX_INVITE_EXCEPT |
  FX_BEND |
  FX_POSES |
  FX_PAIR;
export const helloFx = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) ? v & SERVER_FX : 0);
export const supportsBalancedRobbery = (fx: number): boolean => !!(fx & FX_ROBBERY);
export const LOOT_EXT_SHIFT = 25;
export const LOOT_EXT_MASK = 0xf << LOOT_EXT_SHIFT;
export const LAMP_BIT = 1 << 29;
export const LOOT_N = 10;
export const WEAPON_FULL_MAX = 14 + LOOT_N;
export const LOOT_ALIAS: readonly number[] = [1, 3, 5, 4, 7, 9, 8, 8, 7, 8];
export const weaponWire = (full: number): number => (full >= 0 && full <= WEAPON_MAX ? full : (LOOT_ALIAS[full - WEAPON_MAX - 1] ?? 0));
export const weaponFull = (wire: number, ext: unknown): number =>
  typeof ext === "number" && Number.isInteger(ext) && ext > WEAPON_MAX && ext <= WEAPON_FULL_MAX && weaponWire(ext) === wire ? ext : wire;
export function lootFlagsSafe(f: number): number {
  const ext = (f & LOOT_EXT_MASK) >>> LOOT_EXT_SHIFT;
  if (!ext) return f;
  const base = (f >>> 16) & 0xf;
  return ext <= LOOT_N && LOOT_ALIAS[ext - 1] === base ? f : f & ~LOOT_EXT_MASK;
}

export const SWING_KINDS = ["punch", "haymaker", "shove"] as const;
export const HIT_RANGE_CM = 700;
export const HIT_CAR = 3;
export const HIT_SKI = 4;
export const HIT_THROW = 5;
export const THROW_RANGE_CM = 3500;
export const WEAPON_MAX = 14;
export const GUN_MIN = 11;
export const HIT_SHOT = 6;
export const SHOT_RANGE_CM = 16_000;
export const SHOT_MIN_MS = 250;
export const THROWN_MIN_MS = 250;
export const THROWN_ITEM_MAX = 31;
export const THROWN_RANGE_CM = 600;
export const THROWN_SPEED_CM = 3000;
export const INDOOR_THROW_RANGE_CM = 1800;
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
export const ROB_RANGE_CM = 400;
export const ROB_MAX = 15;
export const ROB_LOOT_SHARE = 0.1;
export const ROB_ANSWER_MS = 10_000;
export const ROB_MIN_MS = 3_000;

export function robberyAmount(balance: number): number {
  if (!Number.isFinite(balance) || balance <= 0) return 0;
  return Math.min(ROB_MAX, Math.floor(balance * ROB_LOOT_SHARE));
}

export function robberyWireAmount(amount: number): number {
  return Math.max(0, Math.min(ROB_MAX, Math.round(amount)));
}

export const CAR_HIT_RANGE_CM = 900;
export const PING_LABEL_MAX = 40;
export const PING_MIN_MS = 20_000;
export const PING_RANGE_CM = 30_000;

export function pingInRange(s: WireState | null, lastOut: readonly [number, number] | null | undefined, x: number, z: number): boolean {
  if (!s) return false;
  if (!s[11]) return Math.hypot(s[0] - x, s[2] - z) <= PING_RANGE_CM;
  return !lastOut || Math.hypot(lastOut[0] - x, lastOut[1] - z) <= PING_RANGE_CM;
}

export const QUEST_OPS = ["open", "roster", "join", "leave", "done", "pass", "mark", "prog"] as const;
export type QuestOp = (typeof QUEST_OPS)[number];
export type QuestData = (number | string)[];
export const QUEST_RATE = 3;
/** what a client sends at its full pace while its connection stalls for some 6 s arrives at once */
export const QUEST_BURST = 24;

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

/**
 * Shot ski rounds ride on the quest relay ("q" / "Q") with questId "shotski" (old clients ignore unknown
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
 * Two friends in one seat: with F.seatByTime whoever the server heard there first keeps it, without it the lower id.
 * The last element is a pose id, only when there is one (POSE_FIRST).
 */
export type WireState = [number, number, number, number, number, number, number, number, number, number, number, string, number?];
export const STATE_LEN = 12;

export type WireLook = [number, number, number, number, number, number, number, number?, number?, number?, number?, number?];

export interface Welcome {
  id: number;
  nick: string;
  room: string;
  cap: number;
  players: { id: number; nick: string; look: WireLook; s: WireState | null }[];
  /** [nick, text, server send time ms]. the time may be missing in old stored history: show no stamp then */
  chat: [string, string, number?][];
  parked?: WireParked[];
  /** with `re`: the parked cars the room still holds as driven by me; an older server does not say */
  pk?: number[];
  t?: number;
  fx?: number;
  drops?: import("../drops/proto").WireDrop[];
  dv?: number[];
  ft?: string;
  /** 1: this hello took back the slot the same page held before its connection dropped (src/net/resume.ts) */
  re?: 1;
  /** webcam watchers in the room (FX_AUDIENCE) */
  wt?: number;
}

/**
 * [propId, x, z, yaw, damage, dent, roll, pitch, flags]: a parked car (world takeable prop id, src/world/props.ts)
 * that a player's car shoved. x/z cm, yaw 0..4095, damage 0..200, dent = 4 crumple zones 0..100 packed base 101
 * (front + rear*101 + left*101^2 + right*101^3), roll/pitch centiradians (flipped only), flags = PK.*  plus bumper
 * states (2 bits each, front << 8, rear << 10).
 */
export type WireParked = [number, number, number, number, number, number, number, number, number];
export const PARKED_LEN = 9;
export const PK = { moving: 1, alarm: 2, flip: 4, airbag: 8, cracked: 16, taken: 32 } as const;
export function releaseParked(p: WireParked): WireParked {
  const out = [...p] as WireParked;
  out[8] &= ~PK.taken;
  return out;
}
export const PARK_RANGE_CM = 30_000;
/** whoever pushed a car and went away never says that it came to rest: after this it has */
export const PARK_STILL_MS = 10_000;
export const PARK_RATE = 15;
export const PARK_KEEP = 96;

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

const NICK_CHAR = /[\p{L}\p{N}_.-]/u;
/** the joiner inside one emoji of several parts (a family) is kept */
const BAD_CHARS = /(\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]?\u200D(?=\p{Extended_Pictographic}))|[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu;
const PILED_MARKS = /(\p{M}{4})\p{M}+/gu;

export function cleanNick(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let out = "";
  for (const ch of raw.normalize("NFC")) {
    if (NICK_CHAR.test(ch)) out += ch;
    if ([...out].length >= NICK_MAX) break;
  }
  return [...out].length >= NICK_MIN && !badName(out) ? out : "";
}

export function nameTrouble(raw: string): string {
  if (cleanNick(raw) === raw && raw) return "";
  if (badName(raw)) return "That name is not allowed. Try another.";
  for (const ch of raw) if (!NICK_CHAR.test(ch)) return ch === " " ? "No spaces, please. Try _ or - instead." : "Only letters, digits, _ . and - work here.";
  return `A name has ${NICK_MIN} to ${NICK_MAX} letters or digits.`;
}

export function cleanChat(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw
    .slice(0, CHAT_MAX * 4)
    .normalize("NFC")
    .replace(BAD_CHARS, "$1")
    .replace(PILED_MARKS, "$1")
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

export function nextRoom(room: string): string {
  const m = /^(.*)-(\d{1,4})$/.exec(room);
  return m ? `${m[1]}-${Number(m[2]) + 1}` : `${room.slice(0, 29)}-2`;
}

export function validLook(v: unknown): WireLook | null {
  if (!Array.isArray(v) || (v.length !== 7 && v.length !== 12)) return null;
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

const emoteSafe = (f: number): number => ((f & EMOTE_MASK) >>> EMOTE_SHIFT > EMOTE_MAX ? f & ~EMOTE_MASK : f);

/**
 * Cross-country skiing on the wire: in mode "ski" (no vehicle) WireState.vcol is otherwise unused, so it carries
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
export function xcSafe(mode: number, veh: number, vcol: number): number {
  if (!(vcol & XC_TAG)) return vcol;
  if (veh !== 0) return vcol;
  if (MODES[mode] !== "ski") return 0;
  if (vcol & ~(XC_TAG | XC_SKATE | 0xfffff) || (vcol & 0xf8) !== 0) return 0;
  if (((vcol >> 8) & 255) < 20) return 0;
  return vcol;
}

export function validState(a: unknown[], from = 0): WireState | null {
  const len = a.length - from;
  if (len !== STATE_LEN && len !== STATE_LEN + 1) return null;
  for (let i = 0; i < STATE_LEN - 1; i++) if (typeof a[from + i] !== "number" || !Number.isFinite(a[from + i])) return null;
  const interior = a[from + 11];
  if (typeof interior !== "string" || interior.length > 40 || (interior && !/^[\w:.-]+$/.test(interior))) return null;
  const pose = a[from + STATE_LEN];
  const state: WireState = [
    clampInt(a[from], -1e7, 1e7),
    clampInt(a[from + 1], -1e5, 1e6),
    clampInt(a[from + 2], -1e7, 1e7),
    clampInt(a[from + 3], 0, 4095),
    clampInt(a[from + 4], 0, MODES.length - 1),
    clampInt(a[from + 5], 0, 30000),
    clampInt(a[from + 6], 0, 100),
    lootFlagsSafe(emoteSafe(clampInt(a[from + 7], 0, FLAGS_MAX))),
    clampInt(a[from + 8], -100, 100),
    clampInt(a[from + 9], 0, VEHICLES.length),
    xcSafe(clampInt(a[from + 4], 0, MODES.length - 1), clampInt(a[from + 9], 0, VEHICLES.length), clampInt(a[from + 10], 0, 0xffffff)),
    interior,
  ];
  if (isInt(pose, POSE_FIRST, POSE_LAST)) state.push(pose);
  return state;
}

export const rideCode = (driver: number, seat: number): number => driver * 4 + (seat & 3);
export const rideDriver = (vcol: number): number => vcol >> 2;
export const rideSeat = (vcol: number): number => vcol & 3;

/**
 * Riding a reindeer (src/player/reindeerRide.ts): mode "walk", veh 0, outdoors, and WireState.vcol (otherwise
 * unused there) = MOUNT_TAG | reindeer size 0..15 (bits 0..3, scale 0.7 + n * 0.025) | herd tint 0..7 (bits 4..6) |
 * bucking (bit 7) | head down grazing (bit 8). Bits 20..23 = 0101: never an XC code (bit 23), so today's servers pass it
 * through unchanged (validState / xcSafe); old clients ignore it and draw a runner. speed / steer / yaw are the
 * reindeer's. No worker change.
 */
export const MOUNT_TAG = 0x500000;
export const MOUNT_TAG_MASK = 0xf00000;
// vcol tag 0x200000 (bits 20..23 = 0010) is taken by src/heli/wire.ts HELI_TAG: a player flying the helicopter (mode "walk").
// vcol tag 0x300000 (bits 20..23 = 0011) is taken by src/heli/wire.ts PAX_TAG: a passenger in someone's helicopter (mode "walk").
// vcol tag 0x400000 (bits 20..23 = 0100) is taken by src/tow/wire.ts TOW_TAG: a skier holding a snowmobile's tow rope.
// vcol tag 0x100000 (bits 20..23 = 0001) is taken by src/bus/wire.ts JOIN_TAG: a bus / tour-coach passenger,
// a lit torch, a sparkler, lying in the snow (mode "walk" / "ski", only when no other code is set). Never bit 23: no
// carrying one (mode "walk"). Layout in src/sledhill/wire.ts. Like MOUNT_TAG it never sets bit 23: no worker change.
export const mountToWire = (scale: number, tint: number, buck: boolean, graze: boolean, hop = false): number =>
  MOUNT_TAG | Math.max(0, Math.min(15, Math.round((scale - 0.7) / 0.025))) | ((tint & 7) << 4) | (buck ? 128 : 0) | (graze ? 256 : 0) | (hop ? 512 : 0);
export const mountFromWire = (v: number): { scale: number; tint: number; buck: boolean; graze: boolean; hop: boolean } | null =>
  (v & MOUNT_TAG_MASK) === MOUNT_TAG
    ? { scale: 0.7 + (v & 15) * 0.025, tint: (v >> 4) & 7, buck: (v & 128) !== 0, graze: (v & 256) !== 0, hop: (v & 512) !== 0 }
    : null;

export const yawToWire = (yaw: number): number => {
  const t = yaw / (Math.PI * 2);
  return Math.round((t - Math.floor(t)) * 4096) & 4095;
};
export const wireToYaw = (q: number): number => (q / 4096) * Math.PI * 2;

/**
 * Client -> server
 *   ["v", to, act, x, z, interior, label, need, except?]  invite player `to` (0 = everyone else in the room) to an activity:
 *                                            act [a-z]{2,12} (src/social ACTS; unknown ones are shown generically so new
 *                                            activities need no server change), x/z = meeting point (cm, world; within
 *                                            INVITE_RANGE_CM of the sender unless they're inside), interior id or "",
 *                                            label <= INVITE_LABEL_MAX, need = more players wanted 0..9,
 *                                            except (only with FX_INVITE_EXCEPT, to = 0) = ids of players it is not for.
 *                                            One per INVITE_MIN_MS; room-wide one per INVITE_ALL_MS; same invitee one per INVITE_PAIR_MS.
 *   ["y", inviterId, ok]                     answer an invite (1 = on my way, 0 = no thanks), once, within INVITE_TTL_MS
 *   ["u", act]                               withdraw my open invites for act (slots filled / activity over)
 * Server -> client (old clients ignore unknown tags, so PROTO stays 1)
 *   ["V", fromId, nick, act, x, z, interior, label, need]   relayed invite (not echoed to the sender);
 *                                            again to a player back from a lost connection, within INVITE_SHOWN_MS
 *   ["Y", fromId, nick, ok]                  (to the inviter only) the invitee's answer; again when the inviter's connection is
 *                                            replaced, within INVITE_PAIR_MS of the invitation
 *   ["U", fromId, act]                       (to players holding an invite from fromId) that invite is withdrawn
 */
export const INVITE_MIN_MS = 8_000;
export const INVITE_ALL_MS = 45_000;
export const INVITE_PAIR_MS = 30_000;
export const INVITE_TTL_MS = 90_000;
export const INVITE_SHOWN_MS = 30_000;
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
  except?: readonly number[];
}

const validExcept = (v: unknown): v is number[] => Array.isArray(v) && v.length < ROOM_CAP && v.every((id) => isInt(id, 1, 1e6));

export function validInvite(a: unknown[], from = 1): WireInvite | null {
  const [to, act, x, z, interior, label, need, except] = a.slice(from);
  if (a.length - from !== 7 && !(a.length - from === 8 && to === 0 && validExcept(except))) return null;
  if (!isInt(to, 0, 1e6) || typeof act !== "string" || !/^[a-z]{2,12}$/.test(act)) return null;
  if (!isInt(x, -400_000, 400_000) || !isInt(z, -400_000, 400_000) || !isInt(need, 0, 9)) return null;
  if (typeof interior !== "string" || interior.length > 40 || (interior && !/^[\w:.-]+$/.test(interior))) return null;
  if (typeof label !== "string") return null;
  const invite = { to, act, x, z, interior, label: [...cleanChat(label)].slice(0, INVITE_LABEL_MAX).join(""), need };
  return validExcept(except) ? { ...invite, except } : invite;
}

/**
 * Snow writing + distance contest ride on the quest relay ("q" / "Q") with questId "pee" (old clients ignore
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
export const PEE_PTS_PER_STR = 10;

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

export const HUNT_QID = "hunt";
export const HUNT_KINDS = 10;
export const HUNT_RANGE_CM = 20000;
export function validHunt(op: string, data: QuestData, s: WireState | null): boolean {
  if (!s || s[11] || op !== "mark" || data.length !== 3) return false;
  const n = (i: number, lo: number, hi: number) => isInt(data[i], lo, hi);
  if (!n(0, -1e7, 1e7) || !n(1, -1e7, 1e7) || !n(2, 0, HUNT_KINDS - 1)) return false;
  return Math.hypot((data[0] as number) - s[0], (data[1] as number) - s[2]) <= HUNT_RANGE_CM;
}

/**
 * A rider tells the room where the NPCs of their tour are (places/levi/content/tours/remote.ts), questId "tours":
 *   prog  [10..15, guideS, guideV, tail0S, tail0V, tail1S, tail1V]   snowmobile safari convoy (dm along the loop, cm/s)
 *   prog  [40, sled]                                                 at the lake shore on an aurora hunt
 *   leave [code]                                                     that tour is over
 * Nothing is stored; servers without this check relay it all the same (validQuest), clients ignore what they don't know.
 */
export const TOURS_QID = "tours";
export function validTours(op: string, data: QuestData, s: WireState | null): boolean {
  if (!s || s[11]) return false;
  const n = (i: number, lo: number, hi: number) => isInt(data[i], lo, hi);
  if (op === "leave") return data.length === 1 && (n(0, 10, 15) || n(0, 40, 40));
  if (op !== "prog") return false;
  if (n(0, 40, 40)) return data.length === 2 && n(1, 0, 1);
  if (!n(0, 10, 15) || data.length !== 7) return false;
  for (let i = 0; i < 3; i++) if (!n(1 + i * 2, -2000, 50000) || !n(2 + i * 2, 0, 2000)) return false;
  return true;
}

/**
 * Cabin guests (src/cabins/guests.ts) ride on the quest relay with questId "cabin"; the invitation itself is an
 * ordinary "v" invite with act "cabin" and the host's room id ("cabin1:k3x9q2") as its interior:
 *   join  [room]          a guest asks the host of that room for its decorations
 *   prog  [room, mask, finds?, tin?]  the host's decorations, one bit each in catalogue order (sent on a join or a change),
 *                         and since the fishing net the finds on their shelf, one bit each in FINDS order (src/fishnet/finds.ts),
 *                         and since the kept New Year's tin its seed plus one, left out when there is none (src/newyeartin/kept.ts)
 *   leave [room]          the host's key to that room is gone, so the invitation ends (older games ignore it)
 * The generic validQuest check is all the server does; a guest takes a room's decorations from the player who
 * invited them into it, and only without an invitation (reloaded inside) from a player standing in the room.
 */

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

/**
 * Player-led conga lines (src/player/conga.ts) ride on the quest relay ("q" / "Q") with questId
 * "congaline" (not "conga": that id is the co-op quest in src/quests/coop.ts). data[0] is always the head (leader):
 *   roster [head, run, m1..m6]   head: the player members in line order (resent every few s while leading = heartbeat)
 *   join   [head, run]           a player asks to join at the tail (the head checks the distance and the cap)
 *   leave  [head, run]           a member left / the head ended the line
 * NPC followers are cosmetic and local to the head's client. Members steer themselves along the head's path.
 */
export const CONGA_QID = "congaline";
export const CONGA_MAX_PLAYERS = 6;
export function validConga(op: string, data: QuestData, sender: number, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => typeof data[i] === "number" && (data[i] as number) >= lo && (data[i] as number) <= hi;
  if (!s || !n(0, 1, 1e7) || !n(1, 0, 1e7)) return false;
  if (op !== "leave" && s[4] !== 0 && s[4] !== 3) return false;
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

/**
 * Live races between players (src/race) ride on the quest relay ("q" / "Q") with questId "race"; old clients ignore it
 * and old servers relay it after validQuest, so PROTO stays 1. data[0] is the host, data[1] the race's token:
 *   open   [host, run, course, xCm, zCm]   host: a race gathers at this start on that course (resent while gathering)
 *   join   [host, run]                     a player at the start asks in
 *   roster [host, run, r1..r5]             host: the racers besides the host (sent on every change and with each open)
 *   prog   [host, run, msLeft]             host: the 3-2-1 is on, msLeft to GO (repeated through the countdown)
 *   mark   [host, run, metres]             a racer's progress along the course, about once a second
 *   done   [host, run, ms]                 a racer's finish time, repeated for a while (a reconnecting racer catches up)
 *   leave  [host, run]                     the host called it off / a racer left or dropped out
 * Times are each racer's own, from their own GO; the room only checks the shape and who may send what.
 */
export const RACE_QID = "race";
export const RACE_MAX = 6;
export const RACE_OPEN_RANGE_CM = 6000;
export const RACE_MAX_MS = 900_000;
export function validRace(op: string, data: QuestData, sender: number, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => isInt(data[i], lo, hi);
  if (!n(0, 1, 1e7) || !n(1, 1, 1e7)) return false;
  const host = data[0] === sender;
  switch (op) {
    case "open":
      if (!host || !s || s[11] || data.length !== 5 || typeof data[2] !== "string" || !data[2] || !n(3, -1e7, 1e7) || !n(4, -1e7, 1e7)) return false;
      return Math.hypot((data[3] as number) - s[0], (data[4] as number) - s[2]) <= RACE_OPEN_RANGE_CM;
    case "join":
      return !host && data.length === 2;
    case "roster":
      if (!host || data.length > 1 + RACE_MAX) return false;
      for (let i = 2; i < data.length; i++) if (!n(i, 1, 1e7) || data[i] === sender || data.indexOf(data[i]) !== i) return false;
      return true;
    case "prog":
      return host && (data.length === 2 || (data.length === 3 && n(2, 0, 10_000)));
    case "mark":
      return data.length === 3 && n(2, 0, 100_000);
    case "done":
      return data.length === 3 && n(2, 1000, RACE_MAX_MS);
    case "leave":
      return data.length === 2;
  }
  return false;
}

/**
 * The village minigames watched and joined by other players (src/minigames/molkkyWire.ts has the messages):
 * questId "molkky" for a mölkky game, which its host runs, and "icefish" for a seat at a hole and a landed fish.
 * The room checks the shape, who may send what, and that a throw or a fish is next to its sender.
 */
export const MOLKKY_QID = "molkky";
export const ICEFISH_QID = "icefish";
export const MINIGAME_NEAR_CM = 3000;
export function validMinigame(qid: string, op: string, data: QuestData, sender: number, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => isInt(data[i], lo, hi);
  const near = (i: number) =>
    !!s && !s[11] && n(i, -1e7, 1e7) && n(i + 1, -1e7, 1e7) && Math.hypot((data[i] as number) - s[0], (data[i + 1] as number) - s[2]) <= MINIGAME_NEAR_CM;
  const str = (i: number) => typeof data[i] === "string" && (data[i] as string).length > 0;
  if (qid === ICEFISH_QID) {
    if (op === "mark") return data.length === 2 && near(0);
    if (op === "done") return data.length === 4 && near(0) && n(2, 0, 15) && n(3, 1, 50_000);
    return false;
  }
  if (!n(0, 1, 1e7) || !n(1, 1, 1e7)) return false;
  const host = data[0] === sender;
  switch (op) {
    case "open":
      return host && data.length === 7 && n(2, 0, 20) && n(3, 0, 4) && str(4) && n(5, 0, 1e7) && n(6, 0, 1e7);
    case "prog":
      return host && data.length === 4 && str(2) && str(3);
    case "join":
      return !host && data.length === 2;
    case "mark":
      return data.length === 7 && n(2, 0, 4) && n(3, -10_000, 10_000) && n(4, 0, 1000) && near(5);
    case "done":
      return host && data.length === 8 && n(2, 0, 4) && str(3) && str(4) && str(5) && n(6, 0, 63) && n(7, -50, 50);
    case "leave":
      return data.length === 2;
  }
  return false;
}

/**
 * The heap a fixed snow cannon blows (src/snowcannon/): questId "cannon", mark [xCm, zCm of the cannon, seconds since it began,
 * seconds until it is whole (may be negative), seconds until it goes]. The room keeps it (src/snowcannon/keep.ts), gives it to those who join, and
 * takes one away with mark [xCm, zCm]. An older server relays it without keeping it, an older client ignores it.
 */
export const CANNON_QID = "cannon";
export const HEAP_LIFE_S = 2880;
export function validHeapMark(op: string, data: QuestData): boolean {
  const [x, z, ago, ready, until] = data as number[];
  return (
    op === "mark" &&
    data.length === 5 &&
    data.every((v) => Number.isInteger(v)) &&
    Math.max(Math.abs(x), Math.abs(z)) < 1e7 &&
    ago >= 0 &&
    until > 0 &&
    ago + until <= HEAP_LIFE_S + 2 &&
    ready >= -ago &&
    ready <= until
  );
}

/**
 * A net lifted from under the ice (src/fishnet/wire.ts), questId "fishnet": a fish is done [xCm, zCm, species, grams],
 * a find is mark [xCm, zCm, its place in FINDS]. An older server relays both, an older client ignores them.
 */
export const FISHNET_QID = "fishnet";
export const NET_NEAR_CM = 1000;
export function validNetLift(op: string, data: QuestData, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => isInt(data[i], lo, hi);
  if (!s || s[11] || !n(0, -1e7, 1e7) || !n(1, -1e7, 1e7)) return false;
  if (Math.hypot((data[0] as number) - s[0], (data[1] as number) - s[2]) > NET_NEAR_CM) return false;
  if (op === "mark") return data.length === 3 && n(2, 0, 63);
  return op === "done" && data.length === 4 && n(2, 0, 15) && n(3, 1, 50_000);
}

/**
 * The open hut on the fell (src/hut): somebody inside changed the wood, the fire or the guest book, so the others there
 * read them from the server again. The server's table has the truth; this carries nothing.
 */
export const HUT_QID = "hut";
export function validHutCall(op: string, data: QuestData, s: WireState | null): boolean {
  return op === "mark" && data.length === 0 && s?.[11] === HUT_QID;
}

/**
 * The bar games and karaoke seen by other players in the same room (src/interiors/barWire.ts has the messages):
 * questId "bargame". The room checks the shape and that the sender is indoors (the receivers compare interiors).
 */
export const BARGAME_QID = "bargame";
export function validBarGame(op: string, data: QuestData, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => isInt(data[i], lo, hi);
  if (!s || !s[11]) return false;
  switch (op) {
    case "mark":
      return data.length === 3 && n(0, 0, 0) && n(1, -400, 400) && n(2, -400, 400);
    case "leave":
      return data.length === 1 && n(0, 0, 0);
    case "done":
      return data.length === 3 && n(0, 0, 2) && n(1, 0, 1000) && n(2, 0, 1000) && (data[0] === 2 || (data[1] as number) <= 2);
  }
  return false;
}

/**
 * Two players arm wrestling each other in a bar (src/interiors/armDuel.ts): questId "armduel". data[0] is the host, who
 * put up the challenge, data[1] the bout's token:
 *   open  [host, run, bet, guest]     host: the other chair is free (guest 0) or taken by that player; resent as a heartbeat
 *   join  [host, run]                 a player asks for the chair
 *   mark  [host, run, pulled]         a player's own pushes so far, in thousandths of the way to the table
 *   done  [host, run, winner, secs]   host: the bout is decided
 *   leave [host, run, conceded]       the host called it off / the guest got up; 1 only from a guest who gives up the bout and its stake
 * The room checks the shape and who may send what; a player already out of the door may still send done and leave.
 * Clients compare interiors. Old servers relay it unchecked and old clients ignore it.
 */
export const ARM_QID = "armduel";
export function validArmDuel(op: string, data: QuestData, sender: number, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => isInt(data[i], lo, hi);
  if (!s || !n(0, 1, 1e7) || !n(1, 1, 1e7)) return false;
  const host = data[0] === sender;
  const indoors = !!s[11];
  switch (op) {
    case "open":
      return host && indoors && data.length === 4 && n(2, 0, 20) && n(3, 0, 1e7) && data[3] !== sender;
    case "join":
      return !host && indoors && data.length === 2;
    case "mark":
      return indoors && data.length === 3 && n(2, 0, 100_000);
    case "done":
      return host && data.length === 4 && n(2, 1, 1e7) && n(3, 0, 60);
    case "leave":
      return data.length === 3 && n(2, 0, host ? 0 : 1);
  }
  return false;
}

/**
 * Players in the same sauna taking the avanto dare together (src/avanto/together.ts has the messages): questId
 * "avanto". The room checks the shape, that only the host opens, and that the sender is indoors (the receivers
 * compare interiors).
 */
export const AVANTO_QID = "avanto";
export const AVANTO_DONE_MAX = 1500;
export function validAvanto(op: string, data: QuestData, sender: number, s: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number) => isInt(data[i], lo, hi);
  if (!s || !s[11] || !n(0, 1, 1e7) || !n(1, 0, 1e7)) return false;
  const host = data[0] === sender;
  switch (op) {
    case "open":
      return host && (data.length === 3 || (data.length === 4 && n(3, 0, AVANTO_DONE_MAX))) && n(2, 0, 1e7);
    case "join":
      return !host && data.length === 2;
    case "done":
      return data.length === 3 && n(2, 0, AVANTO_DONE_MAX);
  }
  return false;
}

/**
 * Village NPCs shared between players (src/npcshare). Each client runs its own crowd; the player an NPC is
 * involved with (a fight, an arrest, a moose near them) owns it and sends its pose, and other players draw a copy.
 * Client -> server ["l", entry, …], at most NPC_ENTRIES entries (NPC_ENTRIES_MAX with FX_CROWD), NPC_RATE messages a second; with no entries it
 * says "I share NPCs" (sent every few seconds), which tells a player near me that I keep the area's animals. An entry is
 *   [slot, kind, x, y, z, yaw, speed, flags, ...look]
 * slot 0..255 is the owner's handle for that NPC while it is sent, kind an NPC_KIND, x/y/z cm (near the sender:
 * npcInRange), yaw 0..4095, speed cm/s, flags as in WireState for people (down, swing and move bits) or the
 * kind's own state code, and the look (0 or NPC_LOOK_LEN ints) when the receiver may not have it yet.
 * With FX_CROWD: a van's flags are its state (0 arriving, 1 parked, 2 leaving); a walker is a villager of the
 * sender's crowd, shown to the players who cede that area to the sender; and a take entry
 *   [ownerSlot, take, x, y, z, yaw, newSlot, ownerId]
 * says the sender has taken over owner's walker in ownerSlot (it hit it, or ran it over) and sends it as newSlot now.
 * With FX_BEARS: a bear's flags are its BEAR_STATES code (low 4 bits) and its size in percent from bit 8, as for a moose.
 * With FX_SKIERS: a skier is a piste skier of the sender's crowd, shown like a walker; its flags are the WireState ski
 * flags (hasSkis, board, plough) and it is drawn as a skiing remote player. A ski patroller adds SKI_PATROL, and
 * SKI_AKJA when it pulls a rescue sled with a hurt skier on it (the receiver makes the hurt skier's look from the
 * patroller's look seed). Both sit in weapon-extension bits that a skier with no weapon bits never reads otherwise.
 * SKI_CARRIED, only without F.hasSkis, marks one on foot at the end of a piste who carries the skis, or the board with F.board; a client that does not know the bit leaves the entry out.
 * SKI_PUPIL (a third such bit) marks a child of the ski class the sender teaches (src/jobs): it is sent to every player near it, whoever keeps the area, and
 * without F.hasSkis while it walks home after the lesson. A client that does not know the bit shows an ordinary skier.
 * SKI_LIFT (the fourth and last such bit) marks somebody who came off a lift, whose seat is in the last bits of the hat's and gloves' colours (src/npc/riders.ts seatLook):
 * the receiver may have seen the same rider get off. A client that does not know the bit shows an ordinary skier.
 * With FX_ANIMALS: an animal is a forest animal of the sender's woods. Its flags: species (ANIMAL_KINDS index; 15 is a marker that says only "I send animals") in the low
 * 4 bits, posture from bit 4 (2 bits), scale in percent from bit 8 (8 bits), height above the ground in decimetres from bit 16.
 * With FX_HUNTERS: a hunter is a member of the sender's hunting party, shown like a walker (flags as a walker's, plus the held rifle in the weapon bits and the throw bit when the sender has joined the party: that party cannot be taken; older senders send neither, and their parties are never taken). A take entry with newSlot 256 names the whole party of that hunter slot within 25 m: the sender ends it; a hunting party's dog is an animal entry, which a client without FX_HUNTERS also receives.
 * With FX_TALK: a say entry is a street encounter's opening line spoken by the sender's walker of that slot; its flags field is the line code (kind * 10000 + line * 1000 + venue index) and the receiver shows it as a speech bubble over that walker's copy.
 * A take entry with newSlot 255 names one of those animals: the sender shot at its copy, took it over, and its keeper's own one runs off.
 */
export const NPC_KIND = { person: 0, officer: 1, moose: 2, van: 3, walker: 4, take: 5, bear: 6, skier: 7, animal: 8, hunter: 9, say: 10 } as const;
export const NPC_KINDS = 11;
export const npcKindOk = (fx: number, kind: number): boolean =>
  kind === NPC_KIND.say
    ? !!(fx & FX_CROWD && fx & FX_TALK)
    : kind === NPC_KIND.hunter
      ? !!(fx & FX_CROWD && fx & FX_HUNTERS)
      : kind === NPC_KIND.animal
        ? !!(fx & FX_CROWD && fx & FX_ANIMALS)
        : kind === NPC_KIND.skier
          ? !!(fx & FX_CROWD && fx & FX_SKIERS)
          : kind === NPC_KIND.bear
            ? !!(fx & FX_CROWD && fx & FX_BEARS)
            : !!(fx & FX_CROWD) || kind < NPC_KIND.van;
export const SKI_PATROL = 1 << 24;
export const SKI_AKJA = 1 << 25;
export const SKI_PUPIL = 1 << 26;
export const SKI_LIFT = 1 << 27;
/** The tuck bit, which nobody on foot reads. */
export const SKI_CARRIED = F.tuck;
/** A say entry in slot KNOWS_SLOT, which no villager ever has, shows nothing anywhere: its flags field lists what the sender's version understands (KNOWS_LIFT: skiers marked SKI_LIFT). Sent every few seconds, so a player who never sends it runs an older version. */
export const KNOWS_SLOT = 255;
export const KNOWS_LIFT = 1;
export const NPC_ENTRIES = 4;
export const NPC_ENTRIES_MAX = 16;
export const NPC_MSG_MAX = 2560;
export const PAIR = "w";
export const PAIR_MSG_MAX = NPC_MSG_MAX + MAX_MSG_BYTES;
export const NPC_LOOK_LEN = 18;
export const NPC_RATE = 6;
export const NPC_RANGE_CM = 15_000;
/** skiers, hunters and other forest walkers, and animals (a hunting party's dog) are left behind by their sender, so they may be further off (an older server drops them past NPC_RANGE_CM) */
export const NPC_FAR_RANGE_CM = 40_000;
const FAR_KINDS: ReadonlySet<number> = new Set([NPC_KIND.skier, NPC_KIND.hunter, NPC_KIND.animal]);
export const npcInRange = (kind: number, cm: number): boolean => cm <= (FAR_KINDS.has(kind) ? NPC_FAR_RANGE_CM : NPC_RANGE_CM);
export const NPC_RELAY_CM = 50_000;
const NPC_HEAD: [number, number][] = [
  [0, 255],
  [0, NPC_KINDS - 1],
  [-1e7, 1e7],
  [-1e5, 1e6],
  [-1e7, 1e7],
  [0, 4095],
  [0, 3000],
  [0, FLAGS_MAX],
];
export const NPC_HEAD_LEN = NPC_HEAD.length;

export function validNpcEntries(a: unknown[], from: number, near: (x: number, z: number, kind: number) => boolean): number[][] | null {
  const n = a.length - from;
  if (n < 0 || n > NPC_ENTRIES_MAX) return null;
  const out: number[][] = [];
  for (let i = from; i < a.length; i++) {
    const e = a[i];
    if (!Array.isArray(e) || (e.length !== NPC_HEAD_LEN && e.length !== NPC_HEAD_LEN + NPC_LOOK_LEN)) return null;
    const v: number[] = [];
    for (let k = 0; k < e.length; k++) {
      const x = e[k];
      if (typeof x !== "number" || !Number.isFinite(x)) return null;
      const [lo, hi] = k < NPC_HEAD_LEN ? NPC_HEAD[k] : [-1, 0xffffff];
      v.push(clampInt(x, lo, hi));
    }
    if (near(v[2], v[4], v[1])) out.push(v);
  }
  return out;
}
