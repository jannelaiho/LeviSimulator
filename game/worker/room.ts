/**
 * Room Durable Object: one instance per room id ("sirkka-1", "sirkka-2", …), up to ROOM_CAP players.
 *
 * Uses the WebSocket Hibernation API (ctx.acceptWebSocket): when nobody sends anything for a few
 * seconds the object is evicted from memory while sockets stay open, so idle rooms cost no duration.
 * Per-connection data that must survive that lives in the socket attachment; chat history lives in
 * the object's SQLite storage (one row). Pings ("ping" -> "pong") are answered by the runtime's
 * auto-response without waking the object.
 *
 * The server is a relay with validation; the game sim stays authoritative on each client.
 */
import { pruneChat } from "./chatKeep"; // (chatfade)
import { DurableObject } from "cloudflare:workers";
import { rosterFor } from "../src/net/feedProto";
import { FIGHT_QID, SNOW_QID, validFight, validSnowball } from "../src/snowball/proto"; // (snowball)
import { MOVE_MIN_CM, SLED_QID, validSledBump } from "../src/sledhill/proto";
import { HANDS_QID, validHands } from "../src/hands/proto";
import { budgetFetch, voiceMessage, voiceOff, VOICE_SERVER_ON, type VoiceConn, type VoiceEnv, type VoiceRoom } from "./voice"; // (voice)
import { VOICE_MSG_MAX } from "../src/voice/proto"; // (voice)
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
import { StatsPend, statsAdd, statsGet, statsVoice, type StatsEnv, type StatsSnap } from "./stats"; // (stats)
import {
  BATCH_MS,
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
  FX_LOOT, // (loot)
  FX_DROPS,
  helloFx,
  supportsBalancedRobbery,
  SERVER_FX,
  weaponFull, // (loot)
  weaponWire, // (loot)
  GUN_MIN, // (guns)
  HIT_SHOT,
  SHOT_RANGE_CM,
  SHOT_MIN_MS,
  THROWN_MIN_MS, // (throw)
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
  validShotski, // (shotski)
  SHOTSKI_QID, // (shotski)
  validLook,
  validParked,
  releaseParked,
  PARK_KEEP,
  PARK_RANGE_CM,
  PARK_RATE,
  PK,
  INVITE_ALL_MS, // (social)
  INVITE_MIN_MS,
  INVITE_PAIR_MS,
  INVITE_RANGE_CM,
  INVITE_TTL_MS,
  validInvite,
  type WireParked,
  validState,
  type Welcome,
  type WireLook,
  type WireState,
  LOOK_MIN_MS, // (profiles)
  EMOTE_MASK, // (pee)
  EMOTE_SHIFT,
  PEE_EMOTE_WIRE,
  PEE_GRACE_MS,
  PEE_QID,
  validPee,
  HUNT_QID, // (hunt)
  validHunt,
  CONGA_QID, // (conga)
  TOURS_QID, // (tours)
  validTours, // (tours)
  validConga, // (conga)
} from "../src/net/protocol";

/** Survives hibernation (ws.serializeAttachment, max 16 KiB). */
interface Attachment {
  room: string;
  /** 0 until the hello was accepted */
  id: number;
  nick: string;
  look: WireLook | null;
  s: WireState | null;
  /** server ms when s was received */
  rx: number;
  /** x / z (cm) of the last state outdoors: inside a building that is its door (where a ping from inside may point) */
  out?: [number, number];
  /** (mpsync) client page-session token from the hello (never sent to others): a reconnect replaces its own stale socket */
  tok?: string;
  /** (voice) 1 = voice chat on (worker/voice.ts): only then is the player connectable */
  v?: 1;
  /** (loot) the client's capability bits from its hello (FX_LOOT: understands found-weapon codes in "T") */
  fx?: number;
  /** this connection's feed token (Welcome.ft): proves a tagged Frostagram post comes from this player */
  ft?: string;
  /** (stats) when this page session joined (ms), for the anonymous session-length buckets */
  jt?: number;
  /** prop cars this connection currently owns on the wire */
  pk?: number[];
  /** (stats) the room's pending stats counters, stashed on one socket so they survive hibernation */
  sp?: StatsSnap;
  /** the things lying about in the room (DropTable.snapshot), stashed on one socket so they survive hibernation */
  dp?: DropSnap;
}

/** In-memory only (rate-limit buckets reset after hibernation, which is fine). */
interface Conn {
  a: Attachment;
  stateTok: number;
  stateT: number;
  chatTok: number;
  chatT: number;
  nickT: number;
  hitTok: number;
  hitT: number;
  /** last "meet here" ping (ms) */
  pingT?: number;
  /** last robbery attempt sent by this player (ms) */
  robT?: number;
  /** who is currently robbing this player, and since when (the victim must answer within ROB_ANSWER_MS) */
  robBy?: { id: number; t: number } | null;
  /** quest message token bucket (src/quests) */
  questTok?: number;
  questT?: number;
  /** last sled bump relayed (ms) */
  sledT?: number;
  /** the last move between two states of this player long enough to tell which way they go (cm) */
  moveX?: number;
  moveZ?: number;
  /** (guns) last shot relayed (ms) */
  shotT?: number;
  /** (throw) last thrown thing relayed */
  throwT?: number;
  /** (netsync) parked-car message token bucket */
  parkTok?: number;
  parkT?: number;
  /** (social) last invite / room-wide invite sent (ms), when each invitee last got one from us, and who invited us (id -> ms) */
  invT?: number;
  invAllT?: number;
  invPair?: Map<number, number>;
  /** (profiles) last outfit update (ms) */
  lookT?: number;
  invBy?: Map<number, number>;
  /** (social) last invite withdrawal (ms) */
  invWdT?: number;
  /** dropped-thing token buckets: drops and grabs */
  dropTok?: number;
  dropT?: number;
  grabTok?: number;
  grabT?: number;
  /** (pee) the last state has the pee pose; when the pose last ended (ms) */
  peeOn?: boolean;
  peeT?: number;
  strikes: number;
  dirty: boolean;
  /** (voice) signalling / credential state (worker/voice.ts) */
  voice?: VoiceConn;
  /** (reloadclone) when this in-memory record was made (connect or wake from hibernation): grace for the silence check */
  born: number;
}

const STATE_RATE = 15; // per second, burst 15
const CHAT_RATE = 1; // per second, burst 3
const CHAT_BURST = 3;
const NICK_COOLDOWN_MS = 10_000;
const MAX_STRIKES = 300;
/** (reloadclone) a joined socket with no message and no auto-answered "ping" for this long is a ghost whose close never
 * reached us. Clients ping every 4 s; a hidden tab's timers can slow to one a minute, hence the margin. */
const SILENT_MS = 90_000;
const REAP_EVERY_MS = 10_000;
const HIT_RATE = 3; // per second, burst 3
const DRIVE_MODE = MODES.indexOf("drive");
const INSIDE_MODE = MODES.indexOf("inside"); // (barfight)
const INDOOR_HIT_RANGE_CM = 400; // (barfight) interior-local, + lag slack
const BRAWL_MODES = new Set([MODES.indexOf("walk"), MODES.indexOf("ski"), MODES.indexOf("crashed")]);

const newConn = (a: Attachment): Conn => ({
  a,
  stateTok: STATE_RATE,
  stateT: Date.now(),
  chatTok: CHAT_BURST,
  chatT: Date.now(),
  nickT: 0,
  hitTok: HIT_RATE,
  hitT: Date.now(),
  strikes: 0,
  dirty: false,
  born: Date.now(),
}); // (reloadclone) born

export class Room extends DurableObject<Env> {
  private conns = new Map<WebSocket, Conn>();
  private history: [string, string, number][] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFlush = 0;
  /** (netsync) latest pose per knocked parked car (prop id -> [ms, ...WireParked]); resting ones persist */
  private parked = new Map<number, [number, ...WireParked]>();
  private parkedSaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** (stats) anonymous counters for the owner dashboard (worker/stats.ts); a no-op unless STATS_KEY is set */
  private st: StatsPend;
  private roomName = "";
  private stHolder: WebSocket | null = null;
  /** (reloadclone) last silent-ghost sweep (ms) */
  private reapT = 0;
  /** things players dropped for anyone to pick up; memory only, kept over hibernation in one socket's attachment */
  private drops = new DropTable();
  private dpHolder: WebSocket | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.st = new StatsPend(env as StatsEnv, ctx); // (stats)
    this.st.onChange = () => this.stStash();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    // Rebuild the roster after waking from hibernation.
    const socks = ctx.getWebSockets();
    const atts: (Attachment | null)[] = [];
    for (const ws of socks) {
      const a = ws.deserializeAttachment() as Attachment | null;
      atts.push(a);
      if (a) this.conns.set(ws, newConn(a));
      if (a?.room) this.roomName = a.room; // (stats)
      if (a?.sp && !this.stHolder) this.st.restore(a.sp), (this.stHolder = ws); // (stats)
    }
    const dh = this.drops.wake(atts);
    if (dh >= 0) this.dpHolder = socks[dh];
    ctx.blockConcurrencyWhile(async () => {
      this.history = (await ctx.storage.get<[string, string, number][]>("chat")) ?? [];
      // (netsync) parked cars knocked about in this room (forget after a day)
      const pk = (await ctx.storage.get<[number, ...WireParked][]>("parked")) ?? [];
      const owned = new Set<number>();
      for (const c of this.conns.values()) for (const propId of c.a.pk ?? []) owned.add(propId);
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
    });
  }

  async fetch(req: Request): Promise<Response> {
    // (feed) live Frostagram push from the Feed DO (only reachable through the FEED -> ROOMS binding: the worker only
    // forwards /api/ws upgrades here): relay ["F", ...] to everyone in the room
    if (req.method === "POST" && new URL(req.url).pathname === "/feed-notify") {
      const t = await req.text();
      if (t.length < 256 && t.startsWith('["F",'))
        for (const [ws, c] of this.conns)
          if (c.a.id)
            try {
              ws.send(t);
            } catch {
              /* closed */
            }
      return new Response(null, { status: 204 });
    }
    // The nicks in this room now, for the Feed DO to check a post's tags (DO-to-DO only, like /feed-notify); none
    // unless the post's feed token belongs to the connection playing its author
    if (req.method === "GET" && new URL(req.url).pathname === "/feed-roster") {
      const q = new URL(req.url).searchParams;
      const players: { nick: string; ft?: string }[] = [];
      for (const c of this.conns.values()) if (c.a.id) players.push({ nick: c.a.nick, ft: c.a.ft });
      const nicks = rosterFor(players, q.get("tok") ?? "", q.get("nick") ?? "");
      return new Response(JSON.stringify(nicks), { headers: { "content-type": "application/json" } });
    }
    // (voice) the TURN byte budget ledger (only in the "~voice-budget" instance; DO-to-DO only, like /feed-notify)
    if (req.method === "POST" && new URL(req.url).pathname === "/voice-budget") return budgetFetch(this.ctx.storage, this.env as VoiceEnv, req);
    // (stats) the "~stats" ledger instance and the voice ledger read (DO-to-DO only, like the two above)
    {
      const p = new URL(req.url).pathname;
      if (req.method === "POST" && p === "/stats-add") return statsAdd(this.ctx.storage, req);
      if (req.method === "GET" && p === "/stats-get") return statsGet(this.ctx.storage);
      if (req.method === "GET" && p === "/stats-voice") return statsVoice(this.ctx.storage, this.env as StatsEnv);
    }
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket upgrade", { status: 426 });
    const room = cleanRoom(new URL(req.url).searchParams.get("room")) || DEFAULT_ROOM;
    this.roomName = room; // (stats)
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    if (this.ctx.getWebSockets().length > ROOM_CAP) {
      server.send(JSON.stringify(["f", nextRoom(room)]));
      server.close(4001, "Room full");
      this.st.f("full"); // (stats)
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
    if (msg.length > MAX_MSG_BYTES && !(VOICE_SERVER_ON && msg.length <= VOICE_MSG_MAX && msg.startsWith('["d",'))) {
      // (voice) an SDP is 1–4 KB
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
    this.statsTick(); // (stats) at most one report a minute, piggybacked on traffic
    if (now - this.reapT > REAP_EVERY_MS) this.reap(ws); // (reloadclone) piggybacked on traffic too

    if (c.a.id === 0) {
      if (m[0] !== "h") return this.strike(ws, c, 1);
      return this.hello(ws, c, m);
    }

    switch (m[0]) {
      case "s": {
        c.stateTok = Math.min(STATE_RATE, c.stateTok + ((now - c.stateT) / 1000) * STATE_RATE);
        c.stateT = now;
        if (c.stateTok < 1) return this.strike(ws, c, 1);
        c.stateTok -= 1;
        const s = validState(m, 1);
        if (!s) return this.strike(ws, c, 2);
        const s0 = c.a.s;
        if (s0 && Math.hypot(s[0] - s0[0], s[2] - s0[2]) >= MOVE_MIN_CM) (c.moveX = s[0] - s0[0]), (c.moveZ = s[2] - s0[2]);
        c.a.s = s;
        c.a.rx = now;
        if (!s[11]) c.a.out = [s[0], s[2]];
        if ((s[7] & EMOTE_MASK) >>> EMOTE_SHIFT === PEE_EMOTE_WIRE)
          c.peeOn = true; // (pee) states are only sent on change
        else if (c.peeOn) (c.peeOn = false), (c.peeT = now);
        c.dirty = true;
        this.scheduleFlush();
        return;
      }
      case "c": {
        c.chatTok = Math.min(CHAT_BURST, c.chatTok + ((now - c.chatT) / 1000) * CHAT_RATE);
        c.chatT = now;
        if (c.chatTok < 1) {
          this.send(ws, ["e", "rate", "Easy there, chatterbox. One message per second."]);
          return this.strike(ws, c, 1);
        }
        const text = cleanChat(m[1]);
        if (!text) return;
        c.chatTok -= 1;
        this.st.f("chat"); // (stats)
        this.history.push([c.a.nick, text, now]);
        pruneChat(this.history, now); // (chatfade) drop lines past CHAT_KEEP_MS on write
        if (this.history.length > CHAT_HISTORY) this.history.splice(0, this.history.length - CHAT_HISTORY);
        void this.ctx.storage.put("chat", this.history);
        this.broadcast(["c", c.a.id, c.a.nick, text, now]);
        return;
      }
      case "n": {
        if (now - c.nickT < NICK_COOLDOWN_MS) {
          this.send(ws, ["e", "rate", "You just changed your name. Give it a few seconds."]);
          return;
        }
        const nick = cleanNick(m[1]);
        if (!nick) {
          this.send(ws, ["e", "nick", `Nicknames are ${2}–${NICK_MAX} letters, digits, _ . or -`]);
          return;
        }
        c.nickT = now;
        c.a.nick = this.uniqueNick(nick, ws);
        ws.serializeAttachment(c.a);
        this.broadcast(["n", c.a.id, c.a.nick]);
        return;
      }
      case "x": {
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
        // improvised weapon index (swings / throws); fists = 0
        const weapon = typeof m[3] === "number" && Number.isInteger(m[3]) && m[3] >= 0 && m[3] <= WEAPON_MAX ? m[3] : 0;
        if (kind === HIT_THROW && weapon === 0) return this.strike(ws, c, 1);
        const full = kind === HIT_CAR || kind === HIT_SKI ? weapon : weaponFull(weapon, m[4]); // (loot) a found weapon's own index (else the look-alike)
        this.st.f("hit"); // (stats) hit claims (relayed or not)
        if (kind === HIT_SHOT && weapon < GUN_MIN) return this.strike(ws, c, 1); // (guns) a shot needs a gun
        let target: Conn | null = null;
        for (const o of this.conns.values()) if (o.a.id === tid) target = o;
        const a = c.a.s,
          t = target?.a.s;
        // (barfight) bar fights: fists / melee swings between two players inside the same interior
        // (interior-local positions; no throws or shots indoors)
        if (target && a && t && (a[11] || t[11])) {
          if ((kind > 2 && kind !== HIT_THROW) || weapon >= GUN_MIN || !a[11] || a[11] !== t[11] || a[4] !== INSIDE_MODE || t[4] !== INSIDE_MODE) return;
          if (Math.hypot(a[0] - t[0], a[2] - t[2]) > (kind === HIT_THROW ? INDOOR_THROW_RANGE_CM : INDOOR_HIT_RANGE_CM)) return; // (throw) a chair across the bar
          if (weapon > 0 && kind !== 2)
            this.broadcast(full !== weapon ? ["X", c.a.id, tid, kind, a[0], a[2], weapon, full] : ["X", c.a.id, tid, kind, a[0], a[2], weapon]); // (loot) full
          else this.broadcast(["X", c.a.id, tid, kind, a[0], a[2]]);
          return;
        }
        // both outdoors, on foot / skis, and actually close to each other (by their last reported states)
        if (!target || !a || !t || a[11] || t[11] || !BRAWL_MODES.has(t[4])) return;
        if (kind === HIT_CAR) {
          // run over: the attacker must be driving
          if (a[4] !== DRIVE_MODE || Math.hypot(a[0] - t[0], a[2] - t[2]) > CAR_HIT_RANGE_CM) return;
          this.broadcast(["X", c.a.id, tid, kind, a[0], a[2], kmh]);
          return;
        }
        // swings and ski collisions: attacker on foot / skis (states are 10 Hz, so "walk" a moment ago is fine)
        if (!BRAWL_MODES.has(a[4])) return;
        if (Math.hypot(a[0] - t[0], a[2] - t[2]) > (kind === HIT_SHOT ? SHOT_RANGE_CM : kind === HIT_THROW ? THROW_RANGE_CM : HIT_RANGE_CM)) return;
        if (kind === HIT_SKI) this.broadcast(["X", c.a.id, tid, kind, a[0], a[2], kmh]);
        else if (weapon > 0 && kind !== 2)
          this.broadcast(full !== weapon ? ["X", c.a.id, tid, kind, a[0], a[2], weapon, full] : ["X", c.a.id, tid, kind, a[0], a[2], weapon]); // (loot) full
        else this.broadcast(["X", c.a.id, tid, kind, a[0], a[2]]);
        return;
      }
      case "b": {
        // (guns) a shot fired: relay to everyone else for the muzzle flash + bang (attacker outdoors on foot / skis)
        const weapon = m[1],
          yaw = m[2],
          pitch = m[3];
        if (typeof weapon !== "number" || !Number.isInteger(weapon) || weapon < GUN_MIN || weapon > WEAPON_MAX) return this.strike(ws, c, 1);
        if (typeof yaw !== "number" || typeof pitch !== "number" || !Number.isFinite(yaw) || !Number.isFinite(pitch)) return this.strike(ws, c, 1);
        if (now - (c.shotT ?? 0) < SHOT_MIN_MS) return;
        const a = c.a.s;
        if (!a || a[11] || !BRAWL_MODES.has(a[4])) return;
        c.shotT = now;
        this.st.f("shot"); // (stats)
        const y = Math.max(-7000, Math.min(7000, Math.round(yaw))),
          p = Math.max(-1600, Math.min(1600, Math.round(pitch)));
        for (const [w2, o] of this.conns) if (o !== c && o.a.id) this.send(w2, ["B", c.a.id, weapon, a[0], a[2], y, p]);
        return;
      }
      case "t": {
        // (throw) something thrown (src/player/throwables.ts): relay to everyone else so they see it fly
        const tv = validThrown(m, 1);
        if (!tv) return this.strike(ws, c, 1);
        if (now - (c.throwT ?? 0) < THROWN_MIN_MS) return;
        const a = c.a.s;
        if (!a || (!a[11] && !BRAWL_MODES.has(a[4])) || (a[11] && a[4] !== INSIDE_MODE)) return;
        if (Math.hypot(a[0] - tv[1], a[2] - tv[3]) > THROWN_RANGE_CM) return;
        c.throwT = now;
        this.st.f("throw"); // (stats)
        const old = tv[0] <= WEAPON_MAX || tv[0] >= 30 ? null : ["T", c.a.id, weaponWire(tv[0]) || 8, ...tv.slice(1)]; // (loot) a found thing: its look-alike for clients without FX_LOOT
        for (const [w2, o] of this.conns) if (o !== c && o.a.id) this.send(w2, old && !(o.a.fx! & FX_LOOT) ? old : ["T", c.a.id, ...tv]);
        return;
      }
      case "r": {
        // going through a knocked-down player's pockets: both outdoors, close, target down (by its last state)
        if (now - (c.robT ?? 0) < ROB_MIN_MS) return;
        const tid = m[1];
        if (typeof tid !== "number" || tid === c.a.id) return this.strike(ws, c, 1);
        let target: Conn | null = null;
        for (const o of this.conns.values()) if (o.a.id === tid) target = o;
        const a = c.a.s,
          t = target?.a.s;
        if (!target || !a || !t || a[11] || t[11] || !BRAWL_MODES.has(a[4]) || !BRAWL_MODES.has(t[4])) return;
        if (!supportsBalancedRobbery(target.a.fx!)) return; // old victims would debit their larger legacy share
        if (!(t[7] & F.down) && t[4] !== MODES.indexOf("crashed")) return;
        if (Math.hypot(a[0] - t[0], a[2] - t[2]) > ROB_RANGE_CM) return;
        if (target.robBy && now - target.robBy.t < ROB_ANSWER_MS) return; // one robber at a time
        c.robT = now;
        this.st.f("rob"); // (stats)
        target.robBy = { id: c.a.id, t: now };
        for (const [w2, o] of this.conns) if (o === target) this.send(w2, ["R", c.a.id, c.a.nick]);
        return;
      }
      case "g": {
        // the victim's answer: only to the player who is robbing them right now, capped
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
      case "p": {
        // "meet here" ping: rate-limited, near the sender's last reported position
        if (now - (c.pingT ?? 0) < PING_MIN_MS) {
          this.send(ws, ["e", "rate", "One meet-up ping per 20 seconds."]);
          return;
        }
        const x = m[1],
          z = m[2];
        if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z)) return this.strike(ws, c, 1);
        // on the map, and near the sender (inside a building: near its door, where they last stood outdoors, if seen)
        if (Math.abs(x) > 400_000 || Math.abs(z) > 400_000 || !pingInRange(c.a.s, c.a.out, x, z)) return;
        const label = [...cleanChat(m[3])].slice(0, PING_LABEL_MAX).join("") || "here";
        c.pingT = now;
        this.st.f("ping"); // (stats)
        this.broadcast(["P", c.a.id, c.a.nick, Math.round(x), Math.round(z), label, now]);
        return;
      }
      case "q": {
        // quest / co-op message: validated + rate-limited relay; clients derive the quest state themselves
        c.questTok = Math.min(QUEST_BURST, (c.questTok ?? QUEST_BURST) + ((now - (c.questT ?? now)) / 1000) * QUEST_RATE);
        c.questT = now;
        if (c.questTok < 1) return this.strike(ws, c, 1);
        const q = validQuest(m[1], m[2], m[3]);
        if (!q) return this.strike(ws, c, 2);
        if (q.qid === SHOTSKI_QID && !validShotski(q.op, q.data, c.a.id, c.a.s ?? null)) return; // (shotski) host-only ops, positions next to the sender
        if (q.qid === HUNT_QID && !validHunt(q.op, q.data, c.a.s ?? null)) return; // (hunt) a kill next to the sender, outdoors
        if (q.qid === PEE_QID && !validPee(q.op, q.data, c.a.s ?? null, !!c.peeOn || now - (c.peeT ?? 0) <= PEE_GRACE_MS)) return; // (pee) snow writing: peeing, outdoors, next to the sender
        if (q.qid === CONGA_QID && !validConga(q.op, q.data, c.a.id, c.a.s ?? null)) return; // (conga) player conga lines: host-only roster, on foot / inside
        if (q.qid === TOURS_QID && !validTours(q.op, q.data, c.a.s ?? null)) return; // (tours) convoy / aurora-watch state of a rider, outdoors
        if (q.qid === SNOW_QID && !validSnowball(q.op, q.data, c.a.s ?? null)) return; // (snowball) throws / hits / scoops next to the sender, outdoors
        if (q.qid === FIGHT_QID && !validFight(q.op, q.data, c.a.s ?? null)) return; // (snowball) Lumisota match open / join / leave / events
        if (q.qid === SLED_QID) {
          // a push on another player: both on sleds and next to each other in the states we have
          let t: Conn | null = null;
          for (const o of this.conns.values()) if (o.a.id === q.data[0]) t = o;
          if (!validSledBump(q.op, q.data, c.a.id, c.a.s ?? null, t?.a.s ?? null, now - (c.sledT ?? 0), c.moveX, c.moveZ, t?.moveX, t?.moveZ)) return;
          c.sledT = now;
        }
        // a hand action (giving, eating, drinking) by a player on foot, on a lift or indoors
        if (q.qid === HANDS_QID && !validHands(q.op, q.data, c.a.s ?? null)) return;
        c.questTok -= 1;
        this.st.f(`q:${q.qid}`); // (stats) quest / co-op relays by quest id (+ open / join / done separately)
        if (q.op === "open" || q.op === "join" || q.op === "done") this.st.f(`q:${q.qid}.${q.op}`);
        this.broadcast(["Q", c.a.id, c.a.nick, q.op, q.qid, q.data]);
        return;
      }
      case "k": {
        // (netsync) a parked car the sender's sim shoved: validated, rate-limited relay; the resting pose is kept for joiners
        c.parkTok = Math.min(PARK_RATE * 2, (c.parkTok ?? PARK_RATE * 2) + ((now - (c.parkT ?? now)) / 1000) * PARK_RATE);
        c.parkT = now;
        if (c.parkTok < 1) return this.strike(ws, c, 1);
        c.parkTok -= 1;
        const pk = validParked(m, 1);
        if (!pk) return this.strike(ws, c, 2);
        const a = c.a.s;
        if (!a || a[11] || Math.hypot(a[0] - pk[1], a[2] - pk[2]) > PARK_RANGE_CM) return;
        if (!this.parked.has(pk[0]) && this.parked.size >= PARK_KEEP) {
          let oldK = -1,
            oldT = Infinity;
          for (const [k, e] of this.parked) if (e[0] < oldT) (oldT = e[0]), (oldK = k);
          this.parked.delete(oldK);
          for (const [ownerWs, owner] of this.conns) {
            if (!owner.a.pk?.includes(oldK)) continue;
            owner.a.pk = owner.a.pk.filter((id) => id !== oldK);
            if (!owner.a.pk.length) delete owner.a.pk;
            try {
              ownerWs.serializeAttachment(owner.a);
            } catch {
              /* closed */
            }
          }
        }
        this.parked.set(pk[0], [now, ...pk]);
        for (const [otherWs, other] of this.conns) {
          if (!other.a.pk?.includes(pk[0])) continue;
          other.a.pk = other.a.pk.filter((id) => id !== pk[0]);
          if (!other.a.pk.length) delete other.a.pk;
          if (otherWs !== ws) {
            try {
              otherWs.serializeAttachment(other.a);
            } catch {
              /* closed */
            }
          }
        }
        if (pk[8] & PK.taken) (c.a.pk ??= []).push(pk[0]);
        ws.serializeAttachment(c.a);
        if (!(pk[8] & PK.moving)) this.saveParked();
        this.st.f("park"); // (stats)
        this.broadcast(["K", c.a.id, ...pk], ws);
        return;
      }
      case "v": {
        // (social) "do it together" invite: rate-limited, near the sender, relayed to one player or everyone else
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
        this.st.f("invite"); // (stats)
        if (v.to === 0) c.invAllT = now;
        const pair = (c.invPair ??= new Map());
        const out = JSON.stringify(["V", c.a.id, c.a.nick, v.act, v.x, v.z, v.interior, v.label, v.need]);
        let sent = 0;
        for (const [w2, o] of this.conns) {
          if (o === c || !o.a.id || (v.to && o.a.id !== v.to)) continue;
          if (now - (pair.get(o.a.id) ?? -Infinity) < INVITE_PAIR_MS) continue; // that player just got one from us
          pair.set(o.a.id, now);
          const by = (o.invBy ??= new Map());
          by.set(c.a.id, now);
          if (by.size > 16) for (const [k, t] of by) if (now - t > INVITE_TTL_MS) by.delete(k);
          try {
            w2.send(out);
            sent++;
          } catch {
            /* closed */
          }
        }
        if (pair.size > 64) for (const [k, t] of pair) if (now - t > INVITE_PAIR_MS) pair.delete(k);
        if (!sent && v.to) this.send(ws, ["e", "rate", "You already invited them. Give them a moment."]);
        return;
      }
      case "o": {
        // (profiles) outfit changed in game: store it (joiners get it in the roster) and tell everyone else
        if (now - (c.lookT ?? 0) < LOOK_MIN_MS) return;
        const look = validLook(m[1]);
        if (!look) return this.strike(ws, c, 1);
        c.lookT = now;
        this.st.f("outfit"); // (stats)
        c.a.look = look;
        ws.serializeAttachment(c.a);
        for (const [w2, o] of this.conns) if (w2 !== ws && o.a.id) this.send(w2, ["O", c.a.id, look]);
        return;
      }
      case "u": {
        // (social) withdraw my open invites (slots filled / activity over): tell whoever still holds one
        const act = m[1];
        if (typeof act !== "string" || !/^[a-z]{2,12}$/.test(act)) return this.strike(ws, c, 1);
        if (now - (c.invWdT ?? 0) < 1000) return;
        c.invWdT = now;
        for (const [w2, o] of this.conns) if (o !== c && o.invBy?.delete(c.a.id)) this.send(w2, ["U", c.a.id, act]);
        return;
      }
      case "y": {
        // (social) answer to an invite: only to someone who invited us recently, once
        const iid = m[1],
          ok = m[2];
        if (typeof iid !== "number" || (ok !== 0 && ok !== 1)) return this.strike(ws, c, 1);
        const t = c.invBy?.get(iid);
        if (t === undefined || now - t > INVITE_TTL_MS) return;
        c.invBy!.delete(iid);
        for (const [w2, o] of this.conns) if (o.a.id === iid) this.send(w2, ["Y", c.a.id, c.a.nick, ok]);
        return;
      }
      case "m":
        return this.dropMessage(ws, c, m, now);
      case "a": // (voice) on / off · TURN credentials · signalling (worker/voice.ts)
      case "i":
      case "d":
      case "z": // (call) phone calls between two players (worker/voice.ts, src/voice/proto.ts callOp)
        if (m[0] === "a" && m[1] === 1)
          this.st.f("voiceOn"); // (stats) asks to switch voice on
        else if (m[0] === "i") this.st.f("voiceCred"); // (stats) TURN credential requests
        voiceMessage(this.voiceRoom(), ws, c, m, now);
        return;
      default:
        return this.strike(ws, c, 1);
    }
  }

  /** (voice) what worker/voice.ts needs from the room */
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
    this.leave(ws);
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
      else ws.close();
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.st.f("wsErr"); // (stats)
    this.leave(ws);
  }

  // ------------------------------------------------------------------ internals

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

  private hello(ws: WebSocket, c: Conn, m: unknown[]): void {
    if (m[1] !== PROTO) {
      this.send(ws, ["e", "version", "The game was updated. Please reload the page."]);
      this.st.f("proto"); // (stats)
      ws.close(4002, "Protocol mismatch");
      return;
    }
    const look = validLook(m[3]);
    if (!look) {
      this.st.f("badHello"); // (stats)
      ws.close(1008, "Bad hello");
      return;
    }
    // (mpsync) reconnect: the same page session may still have a stale socket here (the old connection died without
    // a close reaching us). Drop that ghost quietly and give the player their old id and nick back.
    const tok = typeof m[4] === "string" && /^[a-z0-9]{8,32}$/.test(m[4]) ? m[4] : undefined;
    let ghost: { id: number; nick: string; s: WireState | null; rx: number; jt?: number; out?: [number, number]; pk?: number[] } | null = null; // (stats) jt
    if (tok)
      for (const [w2, o] of this.conns)
        if (w2 !== ws && o.a.id > 0 && o.a.tok === tok) {
          ghost = { id: o.a.id, nick: o.a.nick, s: o.a.s, rx: o.a.rx, jt: o.a.jt, out: o.a.out, pk: o.a.pk };
          this.conns.delete(w2);
          if (w2 === this.dpHolder) this.dpHolder = null; // the table is stashed again on a live socket below
          try {
            w2.serializeAttachment({ ...o.a, id: 0, dp: undefined }); // its late close event must not announce a "leave"
            w2.close(4003, "Replaced by a new connection");
          } catch {
            /* already gone */
          }
        }
    const used = new Set<number>();
    for (const o of this.conns.values()) used.add(o.a.id);
    let id = 1;
    while (used.has(id)) id++;
    if (ghost && !used.has(ghost.id)) id = ghost.id;
    c.a.tok = tok;
    c.a.id = id;
    c.a.jt = ghost?.jt ?? Date.now(); // (stats) a replaced ghost keeps its session start
    this.st.join(m[5], tok, !!ghost); // (stats) m[5] = [touch, phone, gfx, build] (src/net/client.ts)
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
    } else c.a.pk = [];
    ws.serializeAttachment(c.a);
    const players: Welcome["players"] = [];
    for (const [w, o] of this.conns) if (w !== ws && o.a.id > 0 && o.a.look) players.push({ id: o.a.id, nick: o.a.nick, look: o.a.look, s: o.a.s });
    if (pruneChat(this.history, Date.now())) void this.ctx.storage.put("chat", this.history); // (chatfade) old lines are not replayed; write only if something expired
    const welcome: Welcome = { id, nick: c.a.nick, room: c.a.room, cap: ROOM_CAP, players, chat: this.history, t: Date.now(), fx: SERVER_FX }; // (loot) fx // (clock) t = server clock for the shared world time
    welcome.ft = c.a.ft;
    if (c.a.fx & FX_DROPS) {
      const gone = this.drops.sweep(Date.now());
      if (gone.length) this.dropsChanged(gone);
      if (this.drops.items.length) welcome.drops = this.drops.list(Date.now());
      const dv = this.drops.vouch(c.a.tok);
      if (dv) welcome.dv = dv;
    }
    if (this.parked.size) welcome.parked = [...this.parked.values()].map((e) => e.slice(1) as WireParked); // (netsync)
    this.send(ws, ["w", welcome]);
    if (!this.dpHolder && !this.drops.empty) this.dropsStash(); // a replaced socket held the table
    this.broadcast(["j", id, c.a.nick, look], ws);
    this.statsTick(); // (stats)
    this.reap(ws); // (reloadclone) after the welcome: a silent ghost the newcomer was just told about gets its "l" now
  }

  /**
   * (reloadclone) drop joined sockets that have gone silent (SILENT_MS without a message or an auto-answered ping): their
   * page is gone but the close never reached us (reload / tab closed on a flaky link), so everyone kept seeing a frozen
   * clone. Tell the others they left; the late close event must not announce it twice.
   */
  private reap(self: WebSocket): void {
    const now = Date.now();
    this.reapT = now;
    for (const [w, o] of [...this.conns]) {
      if (w === self || o.a.id <= 0) continue;
      let last = Math.max(o.born, o.a.rx);
      try {
        last = Math.max(last, this.ctx.getWebSocketAutoResponseTimestamp(w)?.getTime() ?? 0);
      } catch {
        /* closed */
      }
      if (now - last < SILENT_MS) continue;
      this.st.f("reaped"); // (stats)
      this.leave(w);
      try {
        w.serializeAttachment({ ...o.a, id: 0, dp: undefined });
        w.close(4004, "No sign of life");
      } catch {
        /* already gone */
      }
    }
  }

  private uniqueNick(nick: string, self: WebSocket): string {
    const taken = new Set<string>();
    for (const [w, o] of this.conns) if (w !== self && o.a.id > 0) taken.add(o.a.nick.toLowerCase());
    if (!taken.has(nick.toLowerCase())) return nick;
    for (let n = 2; n < 1000; n++) {
      const suf = String(n);
      const cand = [...nick].slice(0, NICK_MAX - suf.length).join("") + suf;
      if (!taken.has(cand.toLowerCase())) return cand;
    }
    return nick;
  }

  private leave(ws: WebSocket): void {
    const c = this.conns.get(ws) ?? this.conn(ws);
    this.conns.delete(ws);
    const release = (propId: number) => {
      const parked = this.parked.get(propId);
      if (!parked || !(parked[9] & PK.taken)) return;
      let owned = false;
      for (const other of this.conns.values()) {
        if (other.a.pk?.includes(propId)) {
          owned = true;
          break;
        }
      }
      if (owned) return;
      const pose = releaseParked(parked.slice(1) as WireParked);
      this.parked.set(propId, [Date.now(), ...pose]);
      this.saveParked();
      this.broadcast(["K", c?.a.id ?? 0, ...pose]);
    };
    for (const propId of c?.a.pk ?? []) release(propId);
    if (![...this.conns.values()].some((other) => other.a.id > 0 && other.a.pk === undefined)) {
      const owned = new Set<number>();
      for (const other of this.conns.values()) for (const propId of other.a.pk ?? []) owned.add(propId);
      for (const parked of this.parked.values()) if (parked[9] & PK.taken && !owned.has(parked[1])) release(parked[1]);
    }
    if (c?.voice || c?.a.v) voiceOff(this.voiceRoom(), null, c, false); // (voice) forget pairs, revoke the TURN credential ("l" tells the others)
    if (c && c.a.id > 0) this.broadcast(["l", c.a.id]);
    if (c && c.a.id > 0) this.st.leave(c.a.jt, c.a.tok); // (stats)
    if (ws === this.dpHolder) {
      this.dpHolder = null;
      this.dropsStash();
    }
    this.statsTick(true);
  }

  /**
   * A dropped thing put down or picked up. The room is the authority: messages are handled one at a time, so the
   * first grab of an item wins, a later one finds it gone, and a refused drop is handed back to its dropper.
   */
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
      // not here (any more): the grabber hears it is gone, so it stops waiting
      const r = onFoot ? this.drops.grab(id, a[0], a[2], now) : null;
      if (!r || !r.ok) {
        // gone: it stops waiting and forgets it; not from there (too far, not on foot): it stays, try again
        this.send(ws, r && r.why === "gone" ? ["M", OP_GONE, id, 0] : ["M", OP_NOGRAB, id]);
        return;
      }
      this.dropCast(["M", OP_GONE, id, c.a.id]);
      this.dropsStash();
      return;
    }
    return this.strike(ws, c, 1);
  }

  /** Items cleared away: tell the clients and keep the stash current. */
  private dropsChanged(ids: number[]): void {
    for (const id of ids) this.dropCast(["M", OP_GONE, id, 0]);
    this.dropsStash();
  }

  /** To every joined client that understands dropped things. */
  private dropCast(m: unknown): void {
    const s = JSON.stringify(m);
    for (const [ws, c] of this.conns)
      if (c.a.id && c.a.fx! & FX_DROPS)
        try {
          ws.send(s);
        } catch {
          /* closed */
        }
  }

  /** Keep the table in one live socket's attachment (survives hibernation; no storage write). */
  private dropsStash(): void {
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
    } catch {
      /* a closing socket: the next change stashes again */
    }
  }

  /** (stats) keep the pending counters in one live socket's attachment (survives hibernation; no storage write) */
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
          } catch {
            /* closing */
          }
      }
      this.stHolder = h;
      const c = h && this.conns.get(h);
      if (!h || !c) return;
      c.a.sp = this.st.snapshot();
      h.serializeAttachment(c.a);
    } catch {
      /* stats never break a room */
    }
  }

  /** (stats) players online now + the room name to the stats ledger, when a report is due (never throws) */
  private statsTick(roomChanged = false): void {
    let on = 0;
    for (const o of this.conns.values()) if (o.a.id > 0) on++;
    this.st.tick(this.roomName, on, roomChanged && on === 0);
  }

  private strike(ws: WebSocket, c: Conn, n: number): void {
    c.strikes += n;
    this.st.f("strike", n); // (stats)
    if (c.strikes > MAX_STRIKES) {
      if (c.strikes - n <= MAX_STRIKES) this.st.f("kicked"); // (stats)
      ws.close(1008, "Too many invalid or rate-limited messages");
    }
  }

  /** At most one state batch per BATCH_MS; the timer only exists while states are pending, so the object can hibernate. */
  private scheduleFlush(): void {
    if (this.flushTimer) return;
    const wait = Math.max(0, this.lastFlush + BATCH_MS - Date.now());
    this.flushTimer = setTimeout(() => this.flush(), wait);
  }

  private flush(): void {
    this.flushTimer = null;
    const now = Date.now();
    this.lastFlush = now;
    const list: unknown[] = [];
    for (const [ws, c] of this.conns) {
      if (!c.dirty || !c.a.s) continue;
      c.dirty = false;
      list.push([c.a.id, Math.max(0, now - c.a.rx), ...c.a.s]);
      try {
        ws.serializeAttachment(c.a); // keep the last state across hibernation
      } catch {
        /* socket closing */
      }
    }
    if (list.length) this.broadcast(["S", now, list]);
  }

  /** (netsync) persist the parked-car poses, at most every 2 s (only resting poses trigger it). */
  private saveParked(): void {
    if (this.parkedSaveTimer) return;
    this.parkedSaveTimer = setTimeout(() => {
      this.parkedSaveTimer = null;
      void this.ctx.storage.put("parked", [...this.parked.values()]);
    }, 2000);
  }

  private send(ws: WebSocket, m: unknown): void {
    try {
      ws.send(JSON.stringify(m));
    } catch {
      /* closed */
    }
  }

  private broadcast(m: unknown, except?: WebSocket): void {
    const s = JSON.stringify(m);
    for (const [ws, c] of this.conns) {
      if (ws === except || c.a.id === 0) continue;
      try {
        ws.send(s);
      } catch {
        /* closed */
      }
    }
  }
}

/** A fresh Frostagram feed token (FEED_TOKEN_RE): 24 base-36 characters. */
function feedToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => (b % 36).toString(36)).join("");
}
