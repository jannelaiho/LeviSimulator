/** One Durable Object per room id; uses WebSocket hibernation, so per-connection data lives in the socket attachment. */
import { isInt } from "../src/net/checks.ts";
import { chatAlarmAt, pruneChat } from "./chatKeep";
import { hasPlace, HeldSlots, keepsSlot, rosterOf, type Held, type InvitedBy, type RosterEntry, type InviteAnswers } from "../src/net/resume";
import { LOCAL_TEST_RESUME_GRACE_MS, shortHold } from "./feedLimits";
import { DurableObject } from "cloudflare:workers";
import { rosterFor } from "../src/net/feedProto";
import { MOVE_MIN_CM, SLED_QID, validSledBump } from "../src/sledhill/proto";
import "./questChecks";
import { questAllowed } from "./questChecks/registry";
import { ROOF_ROOM_ID, RoofKeep } from "../src/roofload/keep";
import { ROOF_QID } from "../src/roofload/wire";
import { HEAP_ROOM_ID, HeapKeep } from "../src/snowcannon/keep";
import { LANTERN_QID, LANTERN_ROOM_ID } from "../src/snowlantern/wire";
import { KNOCK_QID, SnowKeep, type SnowKeepSave, type SnowOut } from "../src/snowman/keep";
import { budgetFetch, voiceMessage, voiceOff, type VoiceConn, type VoiceEnv, type VoiceRoom, type WireCall } from "./voice";
import { VOICE_MSG_MAX } from "../src/voice/proto";
import {
  DROP_BURST,
  DROP_RANGE_CM,
  DROP_RATE,
  type DropSnap,
  DropTable,
  GRAB_BURST,
  GRAB_RATE,
  OP_DROP,
  OP_GONE,
  OP_GRAB,
  OP_NOGRAB,
  OP_REFUSED,
  validDrop,
} from "../src/drops/proto";
import { helloOptOut } from "./statsAgg";
import { StatsPend, statsAdd, statsErrAdd, statsUniqAdd, fbPage, statsFbAdd, statsGet, statsVoice, type StatsEnv, type StatsSnap } from "./stats";
import {
  BATCH_MS,
  CANNON_QID,
  CHAT_HISTORY,
  cleanChat,
  cleanNick,
  cleanRoom,
  DEFAULT_ROOM,
  HIT_RANGE_CM,
  HIT_CAR,
  HIT_SKI,
  HIT_THROW,
  THROW_RANGE_CM,
  WEAPON_MAX,
  FX_LOOT,
  FX_DROPS,
  helloFx,
  HELLO_WATCH,
  WATCH_MARK,
  validCamId,
  supportsBalancedRobbery,
  SERVER_FX,
  weaponFull,
  weaponWire,
  GUN_MIN,
  HIT_SHOT,
  SHOT_RANGE_CM,
  SHOT_MIN_MS,
  THROWN_MIN_MS,
  THROWN_RANGE_CM,
  INDOOR_THROW_RANGE_CM,
  validThrown,
  ROB_RANGE_CM,
  ROB_ANSWER_MS,
  ROB_MIN_MS,
  robberyWireAmount,
  F,
  CAR_HIT_RANGE_CM,
  MODES,
  MAX_MSG_BYTES,
  nextRoom,
  NICK_MAX,
  PING_LABEL_MAX,
  PING_MIN_MS,
  pingInRange,
  PROTO,
  QUEST_BURST,
  QUEST_RATE,
  ROOM_CAP,
  validQuest,
  validLook,
  validParked,
  releaseParked,
  PARK_KEEP,
  PARK_RANGE_CM,
  PARK_STILL_MS,
  PARK_RATE,
  PK,
  FX_AUDIENCE,
  FX_BEARS,
  FX_CROWD,
  FX_SKIERS,
  FX_ANIMALS,
  FX_HUNTERS,
  FX_TALK,
  FX_NPCS,
  npcKindOk,
  NPC_MSG_MAX,
  PAIR,
  PAIR_MSG_MAX,
  NPC_RELAY_CM,
  npcInRange,
  NPC_RATE,
  validNpcEntries,
  INVITE_ALL_MS,
  INVITE_MIN_MS,
  INVITE_PAIR_MS,
  INVITE_RANGE_CM,
  INVITE_SHOWN_MS,
  INVITE_TTL_MS,
  validInvite,
  type WireParked,
  validState,
  type Welcome,
  type WireLook,
  type WireState,
  LOOK_MIN_MS,
  EMOTE_EXT_BIT,
  EMOTE_MASK,
  EMOTE_SHIFT,
  PEE_EMOTE_WIRE,
  PEE_GRACE_MS,
} from "../src/net/protocol";

interface Attachment {
  room: string;
  id: number;
  nick: string;
  look: WireLook | null;
  s: WireState | null;
  rx: number;
  /** x / z (cm) of the last state outdoors: inside a building that is its door (where a ping from inside may point) */
  out?: [number, number];
  /** client page-session token from the hello (never sent to others): a reconnect replaces its own stale socket */
  tok?: string;
  v?: 1;
  cl?: WireCall;
  fx?: number;
  ft?: string;
  jt?: number;
  pk?: number[];
  sp?: StatsSnap;
  dp?: DropSnap;
  /** a webcam watcher (hello HELLO_WATCH): hears the room but is never shown, counted or reached as a player */
  w?: 1;
  cam?: string;
}

interface Conn {
  a: Attachment;
  stateTok: number;
  stateT: number;
  chatTok: number;
  chatT: number;
  nickT: number;
  hitTok: number;
  hitT: number;
  pingT?: number;
  robT?: number;
  /** the victim must answer within ROB_ANSWER_MS */
  robBy?: { id: number; t: number } | null;
  questTok?: number;
  questT?: number;
  npcTok?: number;
  npcT?: number;
  sledT?: number;
  /** cm */
  moveX?: number;
  moveZ?: number;
  shotT?: number;
  throwT?: number;
  parkTok?: number;
  parkT?: number;
  invT?: number;
  invAllT?: number;
  invPair?: Map<number, number>;
  lookT?: number;
  invBy?: InvitedBy;
  answers?: InviteAnswers;
  dropTok?: number;
  dropT?: number;
  grabTok?: number;
  grabT?: number;
  peeOn?: boolean;
  peeT?: number;
  camT?: number;
  strikes: number;
  strikeT: number;
  dirty: boolean;
  passedT?: number;
  stateGap?: number;
  gatherTill?: number;
  voice?: VoiceConn;
  born: number;
}

const STATE_RATE = 15;
/** a mobile connection that stalls sends everything it held back at once: room for a stall the client itself still waits out */
const STATE_BURST = 150;
/** movers times listeners up to which each position is passed on at once: a pending timer is billed as awake time, a sent message is free */
const AT_ONCE_MAX = 25;
const MOVER_MS = 1000;
/** positions that arrive closer together were held up on the way: only the last of them is passed on */
const HELD_UP_MS = 50;
/** a longer silence from somebody who was sending steadily is a stall, whose first position is out of date */
const STALL_MS = 200;
/** what was held up arrives together: well under HELD_UP_MS, so that the position after it goes at once again */
const GATHER_MS = 30;
const STRIKES_FORGIVEN_PER_S = 1;
const CAM_MIN_MS = 250;
const VIEWERS_MS = 1000;
const CHAT_RATE = 1;
const CHAT_BURST = 3;
const NICK_COOLDOWN_MS = 10_000;
const MAX_STRIKES = 300;
/** a joined socket silent this long is a ghost whose close never reached us; hidden tabs can ping once a minute */
const SILENT_MS = 90_000;
/** this long after somebody else's word of a parked car, the one who speaks next may not have heard it yet */
const PARK_CROSS_MS = 30_000;
/** above ROOM_CAP, because only its hello tells whether a new socket belongs to a player who already has a place */
const SOCKETS_MAX = ROOM_CAP * 2;
const REAP_EVERY_MS = 10_000;
/** the saved roster is written again this often while somebody plays, so that its age tells a restart from an old, empty room */
const ROSTER_FRESH_MS = 600_000;
const HIT_RATE = 3;
const DRIVE_MODE = MODES.indexOf("drive");
const INSIDE_MODE = MODES.indexOf("inside");
const INDOOR_HIT_RANGE_CM = 400;
const BRAWL_MODES = new Set([MODES.indexOf("walk"), MODES.indexOf("ski"), MODES.indexOf("crashed")]);

function sizeAllowed(msg: string): number {
  if (msg.startsWith('["d",')) return VOICE_MSG_MAX;
  if (msg.startsWith('["l",')) return NPC_MSG_MAX;
  return msg.startsWith(`["${PAIR}",`) ? PAIR_MSG_MAX : MAX_MSG_BYTES;
}

const newConn = (a: Attachment): Conn => ({
  a,
  stateTok: STATE_BURST,
  stateT: Date.now(),
  chatTok: CHAT_BURST,
  chatT: Date.now(),
  nickT: 0,
  hitTok: HIT_RATE,
  hitT: Date.now(),
  strikes: 0,
  strikeT: Date.now(),
  dirty: false,
  born: Date.now(),
});

export class Room extends DurableObject<Env> {
  private conns = new Map<WebSocket, Conn>();
  private history: [string, string, number][] = [];
  private chatAlarm = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private viewersTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFlush = 0;
  private parked = new Map<number, [number, ...WireParked]>();
  private parkedBy = new Map<number, { by: number; at: number; otherAt: number }>();
  private parkedSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private rosterSavedT = 0;
  private rosterSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private snow = new SnowKeep();
  private heaps = new HeapKeep();
  private heapSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private roofs = new RoofKeep();
  private roofSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private snowSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private snowSweepT = 0;
  /** no-op unless STATS_KEY is set */
  private st: StatsPend;
  private roomName = "";
  private stHolder: WebSocket | null = null;
  private reapT = 0;
  private drops = new DropTable();
  private dropsSaved = 0;
  private dropsSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private dpHolder: WebSocket | null = null;
  private held: HeldSlots;
  private heldTimer: ReturnType<typeof setTimeout> | null = null;
  private awakeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.held = new HeldSlots(shortHold(env) ? LOCAL_TEST_RESUME_GRACE_MS : undefined);
    this.st = new StatsPend(env as StatsEnv, ctx);
    this.st.onChange = () => this.stStash();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    const socks = ctx.getWebSockets();
    const atts: (Attachment | null)[] = [];
    for (const ws of socks) {
      const a = ws.deserializeAttachment() as Attachment | null;
      atts.push(a);
      if (a) this.conns.set(ws, newConn(a));
      if (a?.room) this.roomName = a.room;
      if (a?.sp && !this.stHolder) this.st.restore(a.sp), (this.stHolder = ws);
    }
    const dh = this.drops.wake(atts);
    if (dh >= 0) this.dpHolder = socks[dh];
    ctx.blockConcurrencyWhile(async () => {
      this.history = (await ctx.storage.get<[string, string, number][]>("chat")) ?? [];
      if (this.history.length) {
        this.chatAlarm = (await ctx.storage.getAlarm()) !== null;
        this.armChatAlarm();
      }
      const pk = (await ctx.storage.get<[number, ...WireParked][]>("parked")) ?? [];
      const live = new Set<number>();
      const owned = new Set<number>();
      for (const c of this.conns.values()) {
        live.add(c.a.id);
        for (const propId of c.a.pk ?? []) owned.add(propId);
      }
      const roster = await ctx.storage.get<{ at: number; players: RosterEntry[] }>("roster");
      this.rosterSavedT = roster?.at ?? 0;
      if (roster && Date.now() - roster.at < ROSTER_FRESH_MS * 1.5 && this.held.holdLost(roster.players, live, Date.now())) this.armHeld();
      for (const h of this.held.map.values()) for (const propId of h.pk ?? []) owned.add(propId);
      if (dh < 0) this.drops.restore(await ctx.storage.get<DropSnap>("drops"));
      this.dropsSaved = this.drops.ver;
      const legacyOwner = [...this.conns.values()].some((c) => c.a.id > 0 && c.a.pk === undefined);
      let changed = false;
      for (const e of pk) {
        if (!Array.isArray(e) || Date.now() - e[0] >= 86_400_000) continue;
        let entry = e;
        let pose = e.slice(1) as WireParked;
        if (pose[8] & PK.taken && !legacyOwner && !owned.has(pose[0])) {
          pose = releaseParked(pose);
          changed = true;
          entry = [e[0], ...pose];
        }
        this.parked.set(pose[0], entry);
      }
      if (changed) void ctx.storage.put("parked", [...this.parked.values()]);
      this.snow.load(await ctx.storage.get<SnowKeepSave>("snowmen"));
      this.heaps.load(await ctx.storage.get("cannonheaps"));
      this.roofs.load(await ctx.storage.get("roofs"));
      this.snowSweep(Date.now());
    });
  }

  /** old chat goes even when nobody ever comes back to the room */
  async alarm(): Promise<void> {
    this.chatAlarm = false;
    pruneChat(this.history, Date.now());
    if (this.history.length) await this.ctx.storage.put("chat", this.history);
    else await this.ctx.storage.delete("chat");
    this.armChatAlarm();
  }

  async fetch(req: Request): Promise<Response> {
    if (req.method === "POST" && new URL(req.url).pathname === "/feed-notify") {
      const t = await req.text();
      if (t.length < 256 && t.startsWith('["F",'))
        for (const [ws, c] of this.conns)
          if (c.a.id)
            try {
              ws.send(t);
            } catch {}
      return new Response(null, { status: 204 });
    }
    // unless the post's feed token belongs to the connection playing its author
    if (req.method === "GET" && new URL(req.url).pathname === "/feed-roster") {
      const q = new URL(req.url).searchParams;
      const players: { nick: string; ft?: string }[] = [];
      for (const c of this.conns.values()) if (c.a.id && !c.a.w) players.push({ nick: c.a.nick, ft: c.a.ft });
      const nicks = rosterFor(players, q.get("tok") ?? "", q.get("nick") ?? "");
      return new Response(JSON.stringify(nicks), { headers: { "content-type": "application/json" } });
    }
    if (req.method === "POST" && new URL(req.url).pathname === "/voice-budget") return budgetFetch(this.ctx.storage, this.env as VoiceEnv, req);
    {
      const p = new URL(req.url).pathname;
      if (req.method === "POST" && p === "/stats-add") return statsAdd(this.ctx.storage, req);
      if (req.method === "POST" && p === "/stats-fb") return statsFbAdd(this.ctx.storage, req);
      if (req.method === "POST" && p === "/stats-err") return statsErrAdd(this.ctx.storage, req);
      if (req.method === "POST" && p === "/stats-uniq") return statsUniqAdd(this.ctx.storage, req);
      if (req.method === "GET" && p === "/stats-get") return statsGet(this.ctx.storage);
      if (req.method === "GET" && p === "/stats-fb") return Response.json(await fbPage(this.ctx.storage, new URL(req.url).searchParams.get("before") ?? ""));
      if (req.method === "GET" && p === "/stats-voice") return statsVoice(this.ctx.storage, this.env as StatsEnv);
    }
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket upgrade", { status: 426 });
    const room = cleanRoom(new URL(req.url).searchParams.get("room")) || DEFAULT_ROOM;
    this.roomName = room;
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    if (this.ctx.getWebSockets().length > SOCKETS_MAX) {
      this.turnAway(server, room);
      return new Response(null, { status: 101, webSocket: client });
    }
    const a: Attachment = { room, id: 0, nick: "", look: null, s: null, rx: 0 };
    server.serializeAttachment(a);
    this.conns.set(server, newConn(a));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer): Promise<void> {
    const c = this.conn(ws);
    if (!c) return;
    if (typeof msg !== "string") return this.strike(ws, c, 5);
    if (msg.length > sizeAllowed(msg)) {
      if (msg.length > MAX_MSG_BYTES * 8) ws.close(1009, "Message too big");
      return this.strike(ws, c, 5);
    }
    let m: unknown;
    try {
      m = JSON.parse(msg);
    } catch {
      return this.strike(ws, c, 2);
    }
    if (!Array.isArray(m) || typeof m[0] !== "string") return this.strike(ws, c, 2);
    const now = Date.now();
    this.statsTick();
    if (now - this.reapT > REAP_EVERY_MS) this.reap(ws);

    if (c.a.id === 0) {
      if (m[0] !== "h") return this.strike(ws, c, 1);
      return this.hello(ws, c, m);
    }
    if (c.a.w) return this.onWatcher(ws, c, m, now);

    switch (m[0]) {
      case "s":
        return this.onState(ws, c, m, now);
      case "c":
        return this.chat(ws, c, m[1], now, c.a.nick);
      case "n":
        return this.onNick(ws, c, m, now);
      case "x":
        return this.onHit(ws, c, m, now);
      case "b":
        return this.onShot(ws, c, m, now);
      case "t":
        return this.onThrown(ws, c, m, now);
      case "r":
        return this.onRob(ws, c, m, now);
      case "g":
        return this.onRobGive(ws, c, m, now);
      case "p":
        return this.onPing(ws, c, m, now);
      case "q":
        return this.onQuest(ws, c, m, now);
      case "k":
        return this.onParked(ws, c, m, now);
      case "v":
        return this.onInvite(ws, c, m, now);
      case "o":
        return this.onLook(ws, c, m, now);
      case "u":
        return this.onInviteWithdraw(ws, c, m);
      case "y":
        return this.onInviteReply(ws, c, m, now);
      case "m":
        return this.dropMessage(ws, c, m, now);
      case "l":
        return this.onNpcs(ws, c, m, now);
      case PAIR:
        return this.onPair(ws, c, m, now);
      case "a":
      case "i":
      case "d":
      case "z":
        if (m[0] === "a" && m[1] === 1) this.st.f("voiceOn");
        else if (m[0] === "i") this.st.f("voiceCred");
        voiceMessage(this.voiceRoom(), ws, c, m, now);
        return;
      default:
        return this.strike(ws, c, 1);
    }
  }

  private onState(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    c.stateTok = Math.min(STATE_BURST, c.stateTok + ((now - c.stateT) / 1000) * STATE_RATE);
    c.stateT = now;
    if (c.stateTok < 1) return this.strike(ws, c, 1);
    c.stateTok -= 1;
    const s = validState(m, 1);
    if (!s) return this.strike(ws, c, 2);
    const s0 = c.a.s;
    if (s0 && Math.hypot(s[0] - s0[0], s[2] - s0[2]) >= MOVE_MIN_CM) (c.moveX = s[0] - s0[0]), (c.moveZ = s[2] - s0[2]);
    c.a.s = s;
    const gap = now - c.a.rx;
    c.a.rx = now;
    if (!s[11]) c.a.out = [s[0], s[2]];
    if (!(s[7] & EMOTE_EXT_BIT) && (s[7] & EMOTE_MASK) >>> EMOTE_SHIFT === PEE_EMOTE_WIRE) c.peeOn = true;
    else if (c.peeOn) (c.peeOn = false), (c.peeT = now);
    c.dirty = true;
    const atOnce = this.movers(now) * this.conns.size <= AT_ONCE_MAX;
    if (atOnce && gap > STALL_MS && (c.stateGap ?? gap) <= STALL_MS) c.gatherTill = now + GATHER_MS;
    c.stateGap = gap;
    if (!atOnce) this.scheduleFlush();
    else {
      const wait = Math.max((c.gatherTill ?? 0) - now, (c.passedT ?? 0) + HELD_UP_MS - now);
      if (wait > 0) this.scheduleFlush(wait);
      else this.flush();
    }
    return;
  }

  private onPair(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    const [, state, npcs] = m;
    if (m.length !== 3 || !Array.isArray(state) || state[0] !== "s" || !Array.isArray(npcs) || npcs[0] !== "l") return this.strike(ws, c, 2);
    this.onState(ws, c, state, now);
    this.onNpcs(ws, c, npcs, now);
  }

  private onNick(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    if (now - c.nickT < NICK_COOLDOWN_MS) {
      this.send(ws, ["e", "nick", "You just changed your name. Give it a few seconds."]);
      return;
    }
    const nick = cleanNick(m[1]);
    if (!nick) {
      this.send(ws, ["e", "nick", `Nicknames are ${2}–${NICK_MAX} letters, digits, _ . or -`]);
      return;
    }
    c.nickT = now;
    const given = this.uniqueNick(nick, ws);
    if (given === c.a.nick) return this.send(ws, ["n", c.a.id, given]);
    c.a.nick = given;
    ws.serializeAttachment(c.a);
    this.saveRoster();
    this.broadcast(["n", c.a.id, c.a.nick]);
    return;
  }

  private onHit(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    c.hitTok = Math.min(HIT_RATE, c.hitTok + ((now - c.hitT) / 1000) * HIT_RATE);
    c.hitT = now;
    if (c.hitTok < 1) return this.strike(ws, c, 1);
    c.hitTok -= 1;
    const tid = m[1],
      kind = m[2];
    if (
      typeof tid !== "number" ||
      tid === c.a.id ||
      (kind !== 0 && kind !== 1 && kind !== 2 && kind !== HIT_CAR && kind !== HIT_SKI && kind !== HIT_THROW && kind !== HIT_SHOT)
    )
      return this.strike(ws, c, 1);
    const kmh = typeof m[3] === "number" && Number.isFinite(m[3]) ? Math.max(0, Math.min(200, Math.round(m[3]))) : 0;
    const weapon = isInt(m[3], 0, WEAPON_MAX) ? m[3] : 0;
    if (kind === HIT_THROW && weapon === 0) return this.strike(ws, c, 1);
    const full = kind === HIT_CAR || kind === HIT_SKI ? weapon : weaponFull(weapon, m[4]);
    this.st.f("hit");
    if (kind === HIT_SHOT && weapon < GUN_MIN) return this.strike(ws, c, 1);
    let target: Conn | null = null;
    for (const o of this.conns.values()) if (o.a.id === tid) target = o;
    const a = c.a.s,
      t = target?.a.s;
    if (target && a && t && (a[11] || t[11])) {
      if ((kind > 2 && kind !== HIT_THROW) || weapon >= GUN_MIN || !a[11] || a[11] !== t[11] || a[4] !== INSIDE_MODE || t[4] !== INSIDE_MODE) return;
      if (Math.hypot(a[0] - t[0], a[2] - t[2]) > (kind === HIT_THROW ? INDOOR_THROW_RANGE_CM : INDOOR_HIT_RANGE_CM)) return;
      if (weapon > 0 && kind !== 2)
        this.broadcast(full !== weapon ? ["X", c.a.id, tid, kind, a[0], a[2], weapon, full] : ["X", c.a.id, tid, kind, a[0], a[2], weapon]);
      else this.broadcast(["X", c.a.id, tid, kind, a[0], a[2]]);
      return;
    }
    if (!target || !a || !t || a[11] || t[11] || !BRAWL_MODES.has(t[4])) return;
    if (kind === HIT_CAR) {
      if (a[4] !== DRIVE_MODE || Math.hypot(a[0] - t[0], a[2] - t[2]) > CAR_HIT_RANGE_CM) return;
      this.broadcast(["X", c.a.id, tid, kind, a[0], a[2], kmh]);
      return;
    }
    if (!BRAWL_MODES.has(a[4])) return;
    if (Math.hypot(a[0] - t[0], a[2] - t[2]) > (kind === HIT_SHOT ? SHOT_RANGE_CM : kind === HIT_THROW ? THROW_RANGE_CM : HIT_RANGE_CM)) return;
    if (kind === HIT_SKI) this.broadcast(["X", c.a.id, tid, kind, a[0], a[2], kmh]);
    else if (weapon > 0 && kind !== 2)
      this.broadcast(full !== weapon ? ["X", c.a.id, tid, kind, a[0], a[2], weapon, full] : ["X", c.a.id, tid, kind, a[0], a[2], weapon]);
    else this.broadcast(["X", c.a.id, tid, kind, a[0], a[2]]);
    return;
  }

  private onShot(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    const weapon = m[1],
      yaw = m[2],
      pitch = m[3];
    if (!isInt(weapon, GUN_MIN, WEAPON_MAX)) return this.strike(ws, c, 1);
    if (typeof yaw !== "number" || typeof pitch !== "number" || !Number.isFinite(yaw) || !Number.isFinite(pitch)) return this.strike(ws, c, 1);
    if (now - (c.shotT ?? 0) < SHOT_MIN_MS) return;
    const a = c.a.s;
    if (!a || a[11] || !BRAWL_MODES.has(a[4])) return;
    c.shotT = now;
    this.st.f("shot");
    const y = Math.max(-7000, Math.min(7000, Math.round(yaw))),
      p = Math.max(-1600, Math.min(1600, Math.round(pitch)));
    for (const [w2, o] of this.conns) if (o !== c && o.a.id) this.send(w2, ["B", c.a.id, weapon, a[0], a[2], y, p]);
    return;
  }

  private onThrown(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    const tv = validThrown(m, 1);
    if (!tv) return this.strike(ws, c, 1);
    if (now - (c.throwT ?? 0) < THROWN_MIN_MS) return;
    const a = c.a.s;
    if (!a || (!a[11] && !BRAWL_MODES.has(a[4])) || (a[11] && a[4] !== INSIDE_MODE)) return;
    if (Math.hypot(a[0] - tv[1], a[2] - tv[3]) > THROWN_RANGE_CM) return;
    c.throwT = now;
    this.st.f("throw");
    const old = tv[0] <= WEAPON_MAX || tv[0] >= 30 ? null : ["T", c.a.id, weaponWire(tv[0]) || 8, ...tv.slice(1)];
    for (const [w2, o] of this.conns) if (o !== c && o.a.id) this.send(w2, old && !(o.a.fx! & FX_LOOT) ? old : ["T", c.a.id, ...tv]);
    return;
  }

  private onRob(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    if (now - (c.robT ?? 0) < ROB_MIN_MS) return;
    const tid = m[1];
    if (typeof tid !== "number" || tid === c.a.id) return this.strike(ws, c, 1);
    let target: Conn | null = null;
    for (const o of this.conns.values()) if (o.a.id === tid) target = o;
    const a = c.a.s,
      t = target?.a.s;
    if (!target || !a || !t || a[11] || t[11] || !BRAWL_MODES.has(a[4]) || !BRAWL_MODES.has(t[4])) return;
    if (!supportsBalancedRobbery(target.a.fx!)) return;
    if (!(t[7] & F.down) && t[4] !== MODES.indexOf("crashed")) return;
    if (Math.hypot(a[0] - t[0], a[2] - t[2]) > ROB_RANGE_CM) return;
    if (target.robBy && now - target.robBy.t < ROB_ANSWER_MS) return;
    c.robT = now;
    this.st.f("rob");
    target.robBy = { id: c.a.id, t: now };
    for (const [w2, o] of this.conns) if (o === target) this.send(w2, ["R", c.a.id, c.a.nick]);
    return;
  }

  private onRobGive(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    const rid = m[1],
      amt = m[2];
    const rb = c.robBy;
    if (typeof rid !== "number" || typeof amt !== "number" || !Number.isFinite(amt)) return this.strike(ws, c, 1);
    if (!rb || rb.id !== rid || now - rb.t > ROB_ANSWER_MS) return;
    c.robBy = null;
    const euros = robberyWireAmount(amt);
    for (const [w2, o] of this.conns) if (o.a.id === rid) this.send(w2, ["G", c.a.id, c.a.nick, euros]);
    return;
  }

  private onPing(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    if (now - (c.pingT ?? 0) < PING_MIN_MS) {
      this.send(ws, ["e", "rate", "One meet-up ping per 20 seconds."]);
      return;
    }
    const x = m[1],
      z = m[2];
    if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z)) return this.strike(ws, c, 1);
    if (Math.abs(x) > 400_000 || Math.abs(z) > 400_000 || !pingInRange(c.a.s, c.a.out, x, z)) return;
    const label = [...cleanChat(m[3])].slice(0, PING_LABEL_MAX).join("") || "here";
    c.pingT = now;
    this.st.f("ping");
    this.broadcast(["P", c.a.id, c.a.nick, Math.round(x), Math.round(z), label, now]);
    return;
  }

  private onQuest(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    c.questTok = Math.min(QUEST_BURST, (c.questTok ?? QUEST_BURST) + ((now - (c.questT ?? now)) / 1000) * QUEST_RATE);
    c.questT = now;
    if (c.questTok < 1) return this.strike(ws, c, 1);
    const q = validQuest(m[1], m[2], m[3]);
    if (!q) return this.strike(ws, c, 2);
    const allowed = questAllowed(q.qid, {
      op: q.op,
      data: q.data,
      sender: c.a.id,
      state: c.a.s ?? null,
      lastOut: c.a.out ?? null,
      peeing: !!c.peeOn || now - (c.peeT ?? 0) <= PEE_GRACE_MS,
      sinceJoinMs: now - c.born,
    });
    if (!allowed) return;
    if (q.qid === SLED_QID) {
      let t: Conn | null = null;
      for (const o of this.conns.values()) if (o.a.id === q.data[0]) t = o;
      if (!validSledBump(q.op, q.data, c.a.id, c.a.s ?? null, t?.a.s ?? null, now - (c.sledT ?? 0), c.moveX, c.moveZ, t?.moveX, t?.moveZ)) return;
      c.sledT = now;
    }
    let snowOut: SnowOut[] = [];
    if (q.qid === KNOCK_QID) {
      const s = c.a.s;
      const r = this.snow.message(c.a.id, c.a.tok, q.data, s ? s[0] : null, s ? s[2] : null, now);
      if (!r.relay) return;
      snowOut = r.out;
    }
    if (q.qid === CANNON_QID) {
      const r = this.heaps.hear(c.a.tok ?? `#${c.a.id}`, q.data, now);
      if (r.kept) this.send(ws, ["Q", HEAP_ROOM_ID, "", "mark", CANNON_QID, r.kept]);
      if (!r.relay) return;
      for (const d of r.gone) this.broadcast(["Q", HEAP_ROOM_ID, "", "mark", CANNON_QID, d]);
      this.saveHeaps();
    }
    if (q.qid === ROOF_QID && this.roofs.hear(q.op, q.data, now)) this.saveRoofs();
    const lantern = q.qid === LANTERN_QID ? this.snow.lanterns.hear(c.a.id, c.a.tok, q.op, q.data, now) : null;
    if (lantern && !lantern.relay) return;
    c.questTok -= 1;
    this.st.f(`q:${q.qid}`);
    if (q.op === "open" || q.op === "join" || q.op === "done") this.st.f(`q:${q.qid}.${q.op}`);
    this.broadcast(["Q", c.a.id, c.a.nick, q.op, q.qid, q.data]);
    if (q.qid === KNOCK_QID) this.snowSent(snowOut, now);
    if (lantern) {
      for (const [op, d] of lantern.answer) this.send(ws, ["Q", LANTERN_ROOM_ID, "", op, LANTERN_QID, d]);
      this.snowSent([], now);
    }
    return;
  }

  private onParked(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    c.parkTok = Math.min(PARK_RATE * 2, (c.parkTok ?? PARK_RATE * 2) + ((now - (c.parkT ?? now)) / 1000) * PARK_RATE);
    c.parkT = now;
    if (c.parkTok < 1) return this.strike(ws, c, 1);
    c.parkTok -= 1;
    const pk = validParked(m, 1);
    if (!pk) return this.strike(ws, c, 2);
    const a = c.a.s;
    // a driver who got out while the connection was away may be far off or indoors by now
    const leaves = !(pk[8] & PK.taken) && !!c.a.pk?.includes(pk[0]);
    if (!leaves && (!a || a[11] || !(this.parkNear(a, pk) || this.sentHome(a, pk, now)))) return;
    if (!this.parked.has(pk[0]) && this.parked.size >= PARK_KEEP) {
      let oldK = -1,
        oldT = Infinity;
      for (const [k, e] of this.parked) if (e[0] < oldT) (oldT = e[0]), (oldK = k);
      this.parked.delete(oldK);
      this.parkedBy.delete(oldK);
      for (const [ownerWs, owner] of this.conns) {
        if (!owner.a.pk?.includes(oldK)) continue;
        owner.a.pk = owner.a.pk.filter((id) => id !== oldK);
        if (!owner.a.pk.length) delete owner.a.pk;
        try {
          ownerWs.serializeAttachment(owner.a);
        } catch {}
      }
    }
    const crossed = this.park(pk, c.a.id, now);
    let ownersChanged = !!c.a.pk?.includes(pk[0]) !== !!(pk[8] & PK.taken);
    for (const [otherWs, other] of this.conns) {
      if (!other.a.pk?.includes(pk[0])) continue;
      other.a.pk = other.a.pk.filter((id) => id !== pk[0]);
      if (!other.a.pk.length) delete other.a.pk;
      if (otherWs !== ws) {
        ownersChanged = true;
        try {
          otherWs.serializeAttachment(other.a);
        } catch {}
      }
    }
    if (pk[8] & PK.taken) (c.a.pk ??= []).push(pk[0]);
    ws.serializeAttachment(c.a);
    if (ownersChanged) this.saveRoster();
    if (!(pk[8] & PK.moving)) this.saveParked();
    this.st.f("park");
    this.broadcast(["K", c.a.id, ...pk], ws);
    if (crossed && !(pk[8] & (PK.moving | PK.taken))) this.send(ws, ["K", 0, ...pk]);
    return;
  }

  private parkNear(a: WireState, pk: WireParked): boolean {
    return Math.hypot(a[0] - pk[1], a[2] - pk[2]) <= PARK_RANGE_CM;
  }

  /** A car that nobody drives may be cleared away to a far place by somebody near where it stood. */
  private sentHome(a: WireState, pk: WireParked, now: number): boolean {
    const e = this.parked.get(pk[0]);
    if (!e || pk[8] & (PK.taken | PK.moving)) return false;
    const last = e.slice(1) as WireParked;
    if (last[8] & PK.taken || (last[8] & PK.moving && now - e[0] < PARK_STILL_MS)) return false;
    return this.parkNear(a, last);
  }

  /** Keeps a car's place. True when another place may still be on its way to `by`, who would take that older one for the newest. */
  private park(pk: WireParked, by: number, now: number): boolean {
    const last = this.parkedBy.get(pk[0]);
    const otherAt = !last ? -Infinity : last.by === by ? last.otherAt : last.at;
    this.parked.set(pk[0], [now, ...pk]);
    this.parkedBy.set(pk[0], { by, at: now, otherAt });
    return now - otherAt < PARK_CROSS_MS;
  }

  private onInvite(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    if (now - (c.invT ?? 0) < INVITE_MIN_MS) {
      this.send(ws, ["e", "rate", "Easy with the invites: one every few seconds."]);
      return;
    }
    const v = validInvite(m, 1);
    if (!v) return this.strike(ws, c, 2);
    const a = c.a.s;
    if (!a || v.to === c.a.id || (!a[11] && Math.hypot(a[0] - v.x, a[2] - v.z) > INVITE_RANGE_CM)) return;
    if (v.to === 0 && now - (c.invAllT ?? 0) < INVITE_ALL_MS) {
      this.send(ws, ["e", "rate", "You just invited everyone. Give them a minute."]);
      return;
    }
    c.invT = now;
    this.st.f("invite");
    if (v.to === 0) c.invAllT = now;
    const pair = (c.invPair ??= new Map());
    const msg = ["V", c.a.id, c.a.nick, v.act, v.x, v.z, v.interior, v.label, v.need];
    const out = JSON.stringify(msg);
    let sent = 0;
    const note = (id: number, o: { invBy?: InvitedBy }): boolean => {
      if ((v.to && id !== v.to) || v.except?.includes(id)) return false;
      if (now - (pair.get(id) ?? -Infinity) < INVITE_PAIR_MS) return false;
      pair.set(id, now);
      const by = (o.invBy ??= new Map());
      by.set(c.a.id, { t: now, act: v.act, msg });
      if (by.size > 16) for (const [k, i] of by) if (now - i.t > INVITE_TTL_MS) by.delete(k);
      return true;
    };
    for (const [w2, o] of this.conns) {
      if (o === c || !o.a.id || o.a.w || !note(o.a.id, o)) continue;
      try {
        w2.send(out);
        sent++;
      } catch {}
    }
    for (const h of this.held.map.values()) if (note(h.id, h)) sent++;
    if (pair.size > 64) for (const [k, t] of pair) if (now - t > INVITE_PAIR_MS) pair.delete(k);
    if (sent) this.stayAwake();
    else if (v.to) this.send(ws, ["e", "rate", "You already invited them. Give them a moment."]);
    return;
  }

  private onLook(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    if (now - (c.lookT ?? 0) < LOOK_MIN_MS) return;
    const look = validLook(m[1]);
    if (!look) return this.strike(ws, c, 1);
    c.lookT = now;
    this.st.f("outfit");
    c.a.look = look;
    ws.serializeAttachment(c.a);
    this.saveRoster();
    for (const [w2, o] of this.conns) if (w2 !== ws && o.a.id) this.send(w2, ["O", c.a.id, look]);
    return;
  }

  private onInviteWithdraw(ws: WebSocket, c: Conn, m: unknown[]): void {
    const act = m[1];
    if (typeof act !== "string" || !/^[a-z]{2,12}$/.test(act)) return this.strike(ws, c, 1);
    const takeBack = (from?: InvitedBy) => from?.get(c.a.id)?.act === act && from.delete(c.a.id);
    let found = false;
    for (const [w2, o] of this.conns) {
      if (!takeBack(o.invBy)) continue;
      found = true;
      this.send(w2, ["U", c.a.id, act]);
    }
    for (const h of this.held.map.values()) if (takeBack(h.invBy)) found = true;
    if (!found) this.strike(ws, c, 1);
  }

  private onInviteReply(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    const iid = m[1],
      ok = m[2];
    if (typeof iid !== "number" || (ok !== 0 && ok !== 1)) return this.strike(ws, c, 1);
    const invite = c.invBy?.get(iid);
    if (!invite || now - invite.t > INVITE_TTL_MS) return;
    c.invBy!.delete(iid);
    const answer = ["Y", c.a.id, c.a.nick, ok];
    for (const [w2, o] of this.conns) {
      if (o.a.id !== iid) continue;
      this.send(w2, answer);
      if (invite.t >= o.born) (o.answers ??= new Map()).set(c.a.id, { until: invite.t + INVITE_PAIR_MS, msg: answer });
    }
    for (const h of this.held.map.values()) if (h.id === iid) (h.answers ??= new Map()).set(c.a.id, { until: Infinity, msg: answer });
    this.stayAwake();
    return;
  }

  /** open invitations and their answers are only in memory, which hibernation empties; a pending timer keeps the room from it */
  private stayAwake(): void {
    if (this.awakeTimer) clearTimeout(this.awakeTimer);
    this.awakeTimer = setTimeout(() => {
      this.awakeTimer = null;
    }, INVITE_SHOWN_MS);
  }

  private onNpcs(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    c.npcTok = Math.min(NPC_RATE + 2, (c.npcTok ?? NPC_RATE + 2) + ((now - (c.npcT ?? now)) / 1000) * NPC_RATE);
    c.npcT = now;
    if (c.npcTok < 1) return this.strike(ws, c, 1);
    c.npcTok -= 1;
    const a = c.a.s;
    const list = validNpcEntries(m, 1, (x, z, kind) => !!a && !a[11] && npcInRange(kind, Math.hypot(a[0] - x, a[2] - z)));
    if (!list) return this.strike(ws, c, 2);
    if (!list.length && m.length > 1) return;
    const out = ["L", c.a.id, now, ...list];
    // a client lacking a capability bit does not know that kind (npcKindOk); entries are filtered once per distinct set
    const byFx = new Map<number, unknown[]>();
    // only players who could see these NPCs; a player with no state yet hears the next one
    for (const [w2, o] of this.conns) {
      const b = o.a.s;
      const fx = o.a.fx ?? 0;
      if (o === c || !o.a.id || o.a.w || !(fx & FX_NPCS) || !b || !a || Math.hypot(a[0] - b[0], a[2] - b[2]) > NPC_RELAY_CM) continue;
      const key = fx & (FX_CROWD | FX_BEARS | FX_SKIERS | FX_ANIMALS | FX_HUNTERS | FX_TALK);
      let msg = byFx.get(key);
      if (!msg) {
        msg = list.every((e) => npcKindOk(fx, e[1])) ? out : ["L", c.a.id, now, ...list.filter((e) => npcKindOk(fx, e[1]))];
        byFx.set(key, msg);
      }
      if (msg.length > 3 || list.length === 0) this.send(w2, msg);
    }
    return;
  }

  private onWatcher(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    if (m[0] === "c") return this.chat(ws, c, m[1], now, `${c.a.nick}${WATCH_MARK}`);
    if (m[0] !== "v") return;
    const cam = validCamId(m[1]);
    if (!cam || cam === c.a.cam) return;
    // the latest camera always counts; only the stored copy is throttled, since the count reads the live one
    c.a.cam = cam;
    if (now - (c.camT ?? 0) >= CAM_MIN_MS) {
      c.camT = now;
      ws.serializeAttachment(c.a);
    }
    this.viewersSoon();
    return;
  }

  private voiceRoom(): VoiceRoom {
    return {
      conns: this.conns,
      env: this.env as VoiceEnv,
      send: (w, m) => this.send(w, m),
      save: (w, c) => w.serializeAttachment((c as Conn).a),
      strike: (w, c, n) => this.strike(w, c as Conn, n),
    };
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.leave(ws, keepsSlot(code));
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
      else ws.close();
    } catch {}
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.st.f("wsErr");
    this.leave(ws, true);
  }

  private conn(ws: WebSocket): Conn | null {
    let c = this.conns.get(ws);
    if (!c) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a) return null;
      c = newConn(a);
      this.conns.set(ws, c);
    }
    return c;
  }

  private turnAway(ws: WebSocket, room: string): void {
    this.send(ws, ["f", nextRoom(room)]);
    ws.close(4001, "Room full");
    this.st.f("full");
  }

  private hello(ws: WebSocket, c: Conn, m: unknown[]): void {
    if (m[1] !== PROTO) {
      this.send(ws, ["e", "version", "The game was updated. Please reload the page."]);
      this.st.f("proto");
      ws.close(4002, "Protocol mismatch");
      return;
    }
    const look = validLook(m[3]);
    if (!look) {
      this.st.f("badHello");
      ws.close(1008, "Bad hello");
      return;
    }
    const watch = m[7] === HELLO_WATCH;
    // a watcher takes no player's slot back and leaves none behind: it has no page token here
    const tok = !watch && typeof m[4] === "string" && /^[a-z0-9]{8,32}$/.test(m[4]) ? m[4] : undefined;
    this.expireHeld(); // a slot past its time is announced as gone before this hello could take it
    const others = [...this.conns].filter(([w]) => w !== ws).map(([, o]) => o.a);
    if (!hasPlace(tok, others, this.held)) return this.turnAway(ws, c.a.room);
    let ghost: {
      id: number;
      nick: string;
      s: WireState | null;
      rx: number;
      jt?: number;
      out?: [number, number];
      pk?: number[];
      invBy?: InvitedBy;
      answers?: InviteAnswers;
    } | null = this.held.take(tok, Date.now());
    if (tok)
      for (const [w2, o] of this.conns)
        if (w2 !== ws && o.a.id > 0 && o.a.tok === tok) {
          ghost = { id: o.a.id, nick: o.a.nick, s: o.a.s, rx: o.a.rx, jt: o.a.jt, out: o.a.out, pk: o.a.pk, invBy: o.invBy, answers: o.answers };
          this.conns.delete(w2);
          if (o.voice || o.a.v) voiceOff(this.voiceRoom(), null, o, false, true);
          if (w2 === this.dpHolder) this.dpHolder = null;
          try {
            w2.serializeAttachment({ ...o.a, id: 0, dp: undefined }); // its late close event must not announce a "leave"
            w2.close(4003, "Replaced by a new connection");
          } catch {}
        }
    const used = new Set<number>();
    for (const o of this.conns.values()) used.add(o.a.id);
    for (const h of this.held.map.values()) used.add(h.id);
    let id = 1;
    while (used.has(id)) id++;
    if (ghost && !used.has(ghost.id)) id = ghost.id;
    c.a.tok = tok;
    c.a.id = id;
    // jt 0 keeps the session out of the length counters (StatsPend.leave skips it)
    const optOut = helloOptOut(m[5]);
    c.a.jt = optOut ? 0 : (ghost?.jt ?? Date.now());
    if (watch) {
      c.a.w = 1;
      this.st.f("watch");
    } else if (!optOut) this.st.join(m[5], tok, !!ghost);
    c.a.look = look;
    c.a.fx = helloFx(m[6]);
    c.a.nick = this.uniqueNick(cleanNick(m[2]) || `Guest${100 + Math.floor(Math.random() * 900)}`, ws);
    c.a.ft = feedToken();
    if (ghost && id === ghost.id) {
      // keep the last known state so others don't see the player blink out while the new socket warms up
      c.a.s = ghost.s;
      c.a.out = ghost.out;
      c.a.rx = ghost.rx;
      c.a.pk = ghost.pk;
      c.invBy = ghost.invBy;
    } else c.a.pk = [];
    ws.serializeAttachment(c.a);
    this.saveRoster();
    const players: Welcome["players"] = [];
    for (const [w, o] of this.conns) if (w !== ws && o.a.id > 0 && o.a.look && !o.a.w) players.push({ id: o.a.id, nick: o.a.nick, look: o.a.look, s: o.a.s });
    // a dropped player is still in the room until their slot expires; the newcomer hears the "l" then
    for (const h of this.held.map.values()) if (h.look) players.push({ id: h.id, nick: h.nick, look: h.look, s: h.s });
    if (pruneChat(this.history, Date.now())) void this.ctx.storage.put("chat", this.history); // old lines are not replayed; write only if something expired
    const welcome: Welcome = { id, nick: c.a.nick, room: c.a.room, cap: ROOM_CAP, players, chat: this.history, t: Date.now(), fx: SERVER_FX };
    welcome.ft = c.a.ft;
    if (ghost && id === ghost.id) {
      welcome.re = 1;
      welcome.pk = ghost.pk ?? [];
    }
    if (c.a.fx & FX_DROPS) {
      const gone = this.drops.sweep(Date.now());
      if (gone.length) this.dropsChanged(gone);
      if (this.drops.items.length) welcome.drops = this.drops.list(Date.now());
      const dv = this.drops.vouch(c.a.tok);
      if (dv) welcome.dv = dv;
    }
    const watchers = this.watchers();
    if (c.a.fx & FX_AUDIENCE && watchers) welcome.wt = watchers;
    if (this.parked.size) welcome.parked = [...this.parked.values()].map((e) => e.slice(1) as WireParked);
    this.send(ws, ["w", welcome]);
    for (const inv of c.invBy?.values() ?? []) {
      if (Date.now() - inv.t >= INVITE_SHOWN_MS) continue;
      this.send(ws, inv.msg);
      this.stayAwake();
    }
    if (welcome.re) for (const answer of ghost?.answers?.values() ?? []) if (Date.now() < answer.until) this.send(ws, answer.msg);
    if (!watch) {
      this.snowSweep(Date.now());
      for (const [by, d] of this.snow.joinMessages()) {
        let nick = "";
        for (const o of this.conns.values()) if (by > 0 && o.a.id === by) nick = o.a.nick;
        this.send(ws, ["Q", by, nick, "mark", KNOCK_QID, d]);
      }
      for (const d of this.heaps.joinMarks(Date.now())) this.send(ws, ["Q", HEAP_ROOM_ID, "", "mark", CANNON_QID, d]);
      for (const d of this.roofs.joinMarks(Date.now())) this.send(ws, ["Q", ROOF_ROOM_ID, "", "roster", ROOF_QID, d]);
    }
    if (!this.dpHolder && !this.drops.empty) this.dropsStash();
    if (!watch) this.broadcast(["j", id, c.a.nick, look], ws);
    else {
      this.send(ws, ["W", this.viewers()]);
      this.tellAudience();
    }
    this.statsTick();
    this.reap(ws);
  }

  /** drop sockets silent for SILENT_MS: their close never reached us */
  private reap(self: WebSocket): void {
    const now = Date.now();
    this.reapT = now;
    this.expireHeld();
    if (now - this.rosterSavedT > ROSTER_FRESH_MS) this.saveRoster();
    for (const [w, o] of [...this.conns]) {
      if (w === self || o.a.id <= 0) continue;
      let last = Math.max(o.born, o.a.rx);
      try {
        last = Math.max(last, this.ctx.getWebSocketAutoResponseTimestamp(w)?.getTime() ?? 0);
      } catch {}
      if (now - last < SILENT_MS) continue;
      this.st.f("reaped");
      this.leave(w);
      try {
        w.serializeAttachment({ ...o.a, id: 0, dp: undefined });
        w.close(4004, "No sign of life");
      } catch {}
    }
  }

  private chat(ws: WebSocket, c: Conn, raw: unknown, now: number, nick: string): void {
    c.chatTok = Math.min(CHAT_BURST, c.chatTok + ((now - c.chatT) / 1000) * CHAT_RATE);
    c.chatT = now;
    if (c.chatTok < 1) {
      this.send(ws, ["e", "rate", "Easy there, chatterbox. One message per second."]);
      return this.strike(ws, c, 1);
    }
    const text = cleanChat(raw);
    if (!text) return;
    c.chatTok -= 1;
    this.st.f("chat");
    this.history.push([nick, text, now]);
    pruneChat(this.history, now);
    if (this.history.length > CHAT_HISTORY) this.history.splice(0, this.history.length - CHAT_HISTORY);
    void this.ctx.storage.put("chat", this.history);
    this.armChatAlarm();
    this.broadcast(["c", c.a.id, nick, text, now]);
  }

  private armChatAlarm(): void {
    const at = this.chatAlarm ? null : chatAlarmAt(this.history);
    if (at === null) return;
    this.chatAlarm = true;
    void this.ctx.storage.setAlarm(at);
  }

  private viewers(): Record<string, number> {
    const n: Record<string, number> = {};
    for (const o of this.conns.values()) if (o.a.w && o.a.cam) n[o.a.cam] = (n[o.a.cam] ?? 0) + 1;
    return n;
  }

  private watchers(): number {
    let n = 0;
    for (const o of this.conns.values()) if (o.a.id > 0 && o.a.w) n++;
    return n;
  }

  private tellAudience(): void {
    const m = ["E", this.watchers()];
    for (const [w, o] of this.conns) if (o.a.id > 0 && !o.a.w && (o.a.fx ?? 0) & FX_AUDIENCE) this.send(w, m);
  }

  private viewersSoon(): void {
    if (this.viewersTimer) return;
    this.viewersTimer = setTimeout(() => {
      this.viewersTimer = null;
      const s = JSON.stringify(["W", this.viewers()]);
      for (const [w, o] of this.conns)
        if (o.a.w)
          try {
            w.send(s);
            // the camera a quick switch ended on (the switch itself stores at most every CAM_MIN_MS)
            w.serializeAttachment(o.a);
          } catch {}
    }, VIEWERS_MS);
  }

  private uniqueNick(nick: string, self: WebSocket): string {
    const taken = new Set<string>();
    for (const [w, o] of this.conns) if (w !== self && o.a.id > 0 && !o.a.w) taken.add(o.a.nick.toLowerCase());
    for (const h of this.held.map.values()) taken.add(h.nick.toLowerCase());
    if (!taken.has(nick.toLowerCase())) return nick;
    for (let n = 2; n < 1000; n++) {
      const suf = String(n);
      const cand = [...nick].slice(0, NICK_MAX - suf.length).join("") + suf;
      if (!taken.has(cand.toLowerCase())) return cand;
    }
    return nick;
  }

  /** with `hold` the connection dropped rather than the player leaving: the slot is kept for RESUME_GRACE_MS */
  private leave(ws: WebSocket, hold = false): void {
    const c = this.conns.get(ws) ?? this.conn(ws);
    this.conns.delete(ws);
    const keep = hold && !!c && c.a.id > 0 && !!c.a.tok && !c.a.w;
    if (keep) {
      const a = c.a;
      this.held.hold(
        { tok: a.tok!, id: a.id, nick: a.nick, look: a.look, s: a.s, rx: a.rx, jt: a.jt, out: a.out, pk: a.pk, invBy: c.invBy, answers: c.answers },
        Date.now(),
      );
      this.st.f("held");
      this.armHeld();
      try {
        ws.serializeAttachment({ ...a, id: 0, dp: undefined }); // a second close or error event on it must not hold the slot again
      } catch {}
    } else {
      if (c?.a.id && c.a.tok) this.held.map.delete(c.a.tok);
      this.releaseCars(c?.a.pk ?? [], c?.a.id ?? 0);
    }
    if (c?.a.id && c.a.tok) this.saveRoster();
    if (c?.voice || c?.a.v) voiceOff(this.voiceRoom(), null, c, false, keep);
    if (c && c.a.id > 0 && !keep && !c.a.w) this.gone(c.a.id);
    if (c?.a.w && c.a.cam) this.viewersSoon();
    if (c?.a.w) this.tellAudience();
    if (c && c.a.id > 0 && !keep && !c.a.w) this.st.leave(c.a.jt, c.a.tok);
    if (c && c.a.id > 0 && !keep && !c.a.w) this.snowSent(this.snow.leave(c.a.id, Date.now()), Date.now());
    if (ws === this.dpHolder) {
      this.dpHolder = null;
      this.dropsStash();
    }
    this.statsTick(true);
  }

  private gone(id: number): void {
    for (const o of this.conns.values()) o.invBy?.delete(id), o.answers?.delete(id);
    for (const h of this.held.map.values()) h.invBy?.delete(id), h.answers?.delete(id);
    this.broadcast(["l", id]);
  }

  private releaseCars(pk: number[], by: number): void {
    const owned = (propId: number) => this.held.owns(propId) || [...this.conns.values()].some((other) => other.a.pk?.includes(propId));
    const release = (propId: number) => {
      const parked = this.parked.get(propId);
      if (!parked || !(parked[9] & PK.taken) || owned(propId)) return;
      const pose = releaseParked(parked.slice(1) as WireParked);
      this.park(pose, 0, Date.now());
      this.saveParked();
      this.broadcast(["K", by, ...pose]);
    };
    for (const propId of pk) release(propId);
    if (![...this.conns.values()].some((other) => other.a.id > 0 && other.a.pk === undefined))
      for (const parked of this.parked.values()) if (parked[9] & PK.taken) release(parked[1]);
  }

  /** a pending timer keeps the object from hibernating; when it is evicted anyway, the saved roster holds everyone again */
  private armHeld(): void {
    if (this.heldTimer) clearTimeout(this.heldTimer);
    this.heldTimer = null;
    const due = this.held.nextDue(Date.now());
    if (due >= 0) this.heldTimer = setTimeout(() => this.expireHeld(), due + 50);
  }

  private expireHeld(): void {
    const gone: Held[] = this.held.expire(Date.now());
    for (const h of gone) {
      this.st.f("heldOut");
      this.gone(h.id);
      this.st.leave(h.jt, h.tok);
      this.releaseCars(h.pk ?? [], h.id);
      this.snowSent(this.snow.leave(h.id, Date.now()), Date.now());
    }
    if (gone.length) {
      this.statsTick(true);
      this.saveRoster();
    }
    this.armHeld();
  }

  private dropMessage(ws: WebSocket, c: Conn, m: unknown[], now: number): void {
    if (!(c.a.fx! & FX_DROPS)) return this.strike(ws, c, 1);
    // a replaced or reaped socket: a late message on it must not count (the room vouches for what it handled)
    if (!(c.a.id > 0)) return;
    const a = c.a.s;
    const onFoot = !!a && !a[11] && (a[4] === MODES.indexOf("walk") || a[4] === MODES.indexOf("ski"));
    if (m[1] === OP_DROP) {
      c.dropTok = Math.min(DROP_BURST, (c.dropTok ?? DROP_BURST) + ((now - (c.dropT ?? now)) / 1000) * DROP_RATE);
      c.dropT = now;
      const d = validDrop(m);
      if (!d) return this.strike(ws, c, 2);
      if (c.dropTok < 1 || !onFoot || Math.hypot(a[0] - d.x, a[2] - d.z) > DROP_RANGE_CM) {
        this.drops.note(c.a.tok, d.nonce, false);
        this.dropsStash();
        return this.send(ws, ["M", OP_REFUSED, d.nonce]);
      }
      c.dropTok -= 1;
      const { item, removed } = this.drops.add(c.a.id, d, now, c.a.tok);
      for (const id of removed) this.dropCast(["M", OP_GONE, id, 0]);
      for (const [w2, o] of this.conns) if (o.a.id && o.a.fx! & FX_DROPS) this.send(w2, ["M", OP_DROP, w2 === ws ? d.nonce : 0, ...item]);
      this.dropsStash();
      return;
    }
    if (m[1] === OP_GRAB) {
      c.grabTok = Math.min(GRAB_BURST, (c.grabTok ?? GRAB_BURST) + ((now - (c.grabT ?? now)) / 1000) * GRAB_RATE);
      c.grabT = now;
      const id = m[2];
      if (m.length !== 3 || typeof id !== "number" || !Number.isInteger(id)) return this.strike(ws, c, 2);
      if (c.grabTok < 1) return this.strike(ws, c, 1);
      c.grabTok -= 1;
      const gone = this.drops.sweep(now);
      if (gone.length) this.dropsChanged(gone);
      const r = onFoot ? this.drops.grab(id, a[0], a[2], now) : null;
      if (!r || !r.ok) {
        this.send(ws, r && r.why === "gone" ? ["M", OP_GONE, id, 0] : ["M", OP_NOGRAB, id]);
        return;
      }
      this.dropCast(["M", OP_GONE, id, c.a.id]);
      this.saveDrops(); // at once: a restart must not lay out again what somebody has taken
      this.dropsStash();
      return;
    }
    return this.strike(ws, c, 1);
  }

  private dropsChanged(ids: number[]): void {
    for (const id of ids) this.dropCast(["M", OP_GONE, id, 0]);
    this.dropsStash();
  }

  private dropCast(m: unknown): void {
    const s = JSON.stringify(m);
    for (const [ws, c] of this.conns)
      if (c.a.id && c.a.fx! & FX_DROPS)
        try {
          ws.send(s);
        } catch {}
  }

  private saveDrops(): void {
    this.dropsSaved = this.drops.ver;
    void this.ctx.storage.put("drops", this.drops.snapshot());
  }

  private dropsStash(): void {
    if (this.drops.ver !== this.dropsSaved)
      this.dropsSaveTimer ??= setTimeout(() => {
        this.dropsSaveTimer = null;
        this.saveDrops();
      }, 2000);
    try {
      let h: WebSocket | null = this.dpHolder && this.conns.get(this.dpHolder)?.a.id ? this.dpHolder : null;
      if (!h) for (const [w, o] of this.conns) if (o.a.id > 0) h = w;
      if (this.dpHolder && this.dpHolder !== h) {
        const old = this.conns.get(this.dpHolder);
        if (old) {
          delete old.a.dp;
          this.dpHolder.serializeAttachment(old.a);
        }
      }
      this.dpHolder = h;
      const c = h && this.conns.get(h);
      if (!h || !c) return;
      if (!this.drops.empty) c.a.dp = this.drops.snapshot();
      else delete c.a.dp;
      h.serializeAttachment(c.a);
    } catch {}
  }

  private stStash(): void {
    try {
      let h: WebSocket | null = null;
      if (this.stHolder && this.conns.get(this.stHolder)?.a.id) h = this.stHolder;
      else for (const [w, o] of this.conns) if (o.a.id > 0) h = w;
      if (this.stHolder && this.stHolder !== h) {
        const old = this.conns.get(this.stHolder);
        if (old)
          try {
            delete old.a.sp;
            this.stHolder.serializeAttachment(old.a);
          } catch {}
      }
      this.stHolder = h;
      const c = h && this.conns.get(h);
      if (!h || !c) return;
      c.a.sp = this.st.snapshot();
      h.serializeAttachment(c.a);
    } catch {}
  }

  private statsTick(roomChanged = false): void {
    let on = 0;
    for (const o of this.conns.values()) if (o.a.id > 0 && !o.a.w) on++;
    this.st.tick(this.roomName, on, roomChanged && on === 0);
  }

  private strike(ws: WebSocket, c: Conn, n: number): void {
    const now = Date.now();
    c.strikes = Math.max(0, c.strikes - ((now - c.strikeT) / 1000) * STRIKES_FORGIVEN_PER_S) + n;
    c.strikeT = now;
    this.st.f("strike", n);
    if (c.strikes > MAX_STRIKES) {
      if (c.strikes - n <= MAX_STRIKES) this.st.f("kicked");
      ws.close(1008, "Too many invalid or rate-limited messages");
    }
  }

  private movers(now: number): number {
    let n = 0;
    for (const c of this.conns.values()) if (c.a.s && now - c.a.rx < MOVER_MS) n++;
    return n;
  }

  private scheduleFlush(wait = Math.max(0, this.lastFlush + BATCH_MS - Date.now())): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), wait);
  }

  private flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const now = Date.now();
    this.lastFlush = now;
    const list: unknown[] = [];
    let gathering = 0;
    for (const [ws, c] of this.conns) {
      if (!c.dirty || !c.a.s) continue;
      if ((c.gatherTill ?? 0) > now) {
        gathering = Math.max(gathering, c.gatherTill! - now);
        continue;
      }
      c.dirty = false;
      c.passedT = now;
      list.push([c.a.id, Math.max(0, now - c.a.rx), ...c.a.s]);
      try {
        ws.serializeAttachment(c.a);
      } catch {}
    }
    if (list.length) this.broadcast(["S", now, list]);
    if (gathering) this.scheduleFlush(gathering);
  }

  private saveParked(): void {
    if (this.parkedSaveTimer) return;
    this.parkedSaveTimer = setTimeout(() => {
      this.parkedSaveTimer = null;
      void this.ctx.storage.put("parked", [...this.parked.values()]);
    }, 2000);
  }

  private saveRoster(): void {
    this.rosterSaveTimer ??= setTimeout(() => {
      this.rosterSaveTimer = null;
      this.rosterSavedT = Date.now();
      const live = [...this.conns.values()].filter((c) => !c.a.w).map((c) => c.a);
      void this.ctx.storage.put("roster", { at: this.rosterSavedT, players: rosterOf(live, this.held) });
    }, 500);
  }

  private snowSent(out: SnowOut[], now: number): void {
    for (const [id, d] of out) this.broadcast(["Q", id, "", "mark", KNOCK_QID, d]);
    if (now - this.snowSweepT > 60_000) this.snowSweep(now);
    else {
      this.lanternsSent();
      this.saveSnow();
    }
  }

  private lanternsSent(): void {
    for (const [op, d] of this.snow.lanterns.take()) this.broadcast(["Q", LANTERN_ROOM_ID, "", op, LANTERN_QID, d]);
  }

  private snowSweep(now: number): void {
    this.snowSweepT = now;
    const live = new Set<number>();
    for (const c of this.conns.values()) if (c.a.id > 0) live.add(c.a.id);
    for (const h of this.held.map.values()) live.add(h.id);
    const out = this.snow.sweep(live, now);
    for (const [id, d] of out) this.broadcast(["Q", id, "", "mark", KNOCK_QID, d]);
    this.lanternsSent();
    this.saveSnow();
  }

  private saveSnow(): void {
    if (!this.snow.dirty || this.snowSaveTimer) return;
    this.snowSaveTimer = setTimeout(() => {
      this.snowSaveTimer = null;
      void this.ctx.storage.put("snowmen", this.snow.save());
    }, 2000);
  }

  private saveHeaps(): void {
    this.heapSaveTimer ??= setTimeout(() => {
      this.heapSaveTimer = null;
      void this.ctx.storage.put("cannonheaps", this.heaps.list);
    }, 2000);
  }

  private saveRoofs(): void {
    this.roofSaveTimer ??= setTimeout(() => {
      this.roofSaveTimer = null;
      void this.ctx.storage.put("roofs", this.roofs.save());
    }, 2000);
  }

  private send(ws: WebSocket, m: unknown): void {
    try {
      ws.send(JSON.stringify(m));
    } catch {}
  }

  private broadcast(m: unknown, except?: WebSocket): void {
    const s = JSON.stringify(m);
    for (const [ws, c] of this.conns) {
      if (ws === except || c.a.id === 0) continue;
      try {
        ws.send(s);
      } catch {}
    }
  }
}

function feedToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => (b % 36).toString(36)).join("");
}
