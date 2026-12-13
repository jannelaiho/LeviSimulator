/**
 * Online multiplayer + text chat (client side).
 *
 * main.ts wiring (all of it):
 *   const net = new Net({ scene, world, hudRoot: hud.root, bubbles: npcs.bubbles, controls, toast, titleSlot: title.slot, avatar });
 *   net.start()                                  once the player is in the game (after the intro)
 *   if (net.onKey(code, e, overlaysOpen)) return; first thing in controls.onPress
 *   net.update(dt, state, camera, clock)         every frame, before renderer.render
 *
 * The local sim stays authoritative; we only broadcast what remote clients need to draw us.
 */
import { skisAway } from "../sim/skiStash";
import * as THREE from "three";
import type { World } from "../types";
import { hourOfDay, type SimState, type Toast } from "../sim";
import type { DriveState } from "../sim/driveTypes";
import { downGetUp } from "../sim/fall";
import type { Controls } from "../player/controls";
import type { Look } from "../npc/rig";
import type { Bubbles } from "../npc/talk";
import { ChatUi } from "./chat";
import { NetClient, type NetStatus } from "./client";
import { RESUME_GRACE_MS } from "./resume";
import { loadIdentity, randomLook, randomNick, saveIdentity, toLook, type Identity } from "./identity";
import { HIT_SHOT, HIT_THROW, validParked, type WireParked } from "./protocol";
import { EMOTE_EXT_BIT, FX_EMOTE_EXT, FX_LOOT, FX_WATCH_CHAT, LAMP_BIT, LOOT_EXT_MASK, WEAPON_MAX, weaponWire } from "./protocol";

/** a weapon index for an "x" message: the wire-safe look-alike, plus the found weapon's own index after it */
const xw = (weapon: number): number[] => (weapon > WEAPON_MAX ? [weaponWire(weapon), weapon] : [weapon]);
import type { WireInvite } from "./protocol";
import { xcToWire } from "./protocol";
import { readFeedToken } from "./feedProto";
import {
  cleanNick,
  cleanRoom,
  aiTaxiOnWire,
  F,
  MODES,
  NICK_MAX,
  rideCode,
  rideDriver,
  rideSeat,
  ROOM_CAP,
  SWING_KINDS,
  HIT_CAR,
  HIT_SKI,
  VEHICLES,
  yawToWire,
  type WireLook,
  type WireState,
} from "./protocol";
import { type RemotePlayer, RemotePlayers, sampleFrom, type CarPose } from "./remotes";
import { MOVES, STANCE, moveBits } from "../combat/moves";
import { climbToWire } from "../player/climbPose";
import { voiceTakesT } from "../voice/flag";
import { isHotTubSeat } from "../world/seats";
import { onBoard } from "../sim/board";

export interface RideOffer {
  id: number;
  nick: string;
  car: CarPose;
  used: Set<number>;
}

export interface NetOptions {
  scene: THREE.Scene;
  world: World;
  hudRoot: HTMLElement;
  bubbles: Bubbles;
  controls: Controls;
  toast: (t: Toast) => void;
  titleSlot?: HTMLElement | null;
  avatar?: { root: THREE.Object3D; headAt?: (out: THREE.Vector3) => THREE.Vector3 };
}

const SEND_MS = 100;
const KEEPALIVE_MS = 20_000;
/** a drop shorter than this reconnects without a toast */
const OFFLINE_TOAST_MS = 6_000;
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
const _hsl = { h: 0, s: 0, l: 0 };
const nickColor = (n: number) => {
  const c = new THREE.Color(n).getHSL(_hsl);
  return `#${new THREE.Color().setHSL(c.h, Math.min(c.s, 0.85), Math.max(c.l, 0.66)).getHexString()}`;
};

export class Net {
  readonly id: Identity;
  readonly client: NetClient;
  readonly remotes: RemotePlayers;
  readonly chat: ChatUi;
  selfId = 0;
  /** true = joined but don't send our state yet (the "near players" start is still placing us) */
  holdSend = false;
  private started = false;
  /** a player back on the title watches the webcams on their own connection: their state is not sent meanwhile */
  private watchHeld = false;
  /** the room a watch just left: a trip's welcome into it replays only the chat the watcher has not shown */
  private chatSeenRoom = "";
  private sendT = 0;
  private lastSent = "";
  private lastSentAt = 0;
  private liftTypes = new Map<string, string>();
  private localChatPos = new THREE.Vector3();
  private pendingRemoteChat: { id: number; remote: RemotePlayer; nick: string; text: string }[] = [];
  private everOnline = false;
  /** the room of the last welcome: a welcome back into it after a drop keeps the others drawn */
  private welcomeRoom = "";
  /** the last welcome resumed our earlier place in the room (same id) rather than joining afresh */
  resumed = false;
  /** newest chat line time seen (server ms), so a welcome after a drop replays only what we missed */
  private lastChatAt = 0;
  private offlineT = 0;
  private forgetT = 0;
  private offlineToasted = false;
  private hudT = 0;
  interiorFlags?: () => number;
  emoteBits?: () => number;
  weaponBits?: () => number;
  lampBits?: () => number;
  serverFx = 0;
  feedToken = "";
  crashBits?: () => number;
  /** riding a reindeer: WireState.vcol code in mode "walk" (protocol.ts mountToWire; src/player/reindeerRide.ts), 0 = not riding */
  mountBits?: () => number;
  /** on / carrying a sled: WireState.vcol code in mode "ski" (seated) / "walk" (src/sledhill/wire.ts, SLED_TAG 0x600000), 0 = none */
  sledBits?: () => number;
  /** holding a snowmobile's tow rope: WireState.vcol code in mode "ski" (src/tow/wire.ts, TOW_TAG 0x400000), 0 = none */
  towBits?: () => number;
  /** the driver whose tow rope a sled rider holds, or -1 (src/tow); the sled code carries it */
  towDriver?: () => number;
  /** bus passenger / torch / sparkler / lying in the snow: JOIN_TAG 0x100000 code (src/bus/wire.ts), only when no other vcol code is set; 0 = none */
  joinBits?: () => number;
  onHitByPlayer?: (kind: (typeof SWING_KINDS)[number] | "throw" | "shot", nick: string, ax: number, az: number, weapon: number, attacker?: number) => void;
  onRobbed?: (robber: number, nick: string) => void;
  onLoot?: (victim: number, nick: string, euros: number) => void;
  weaponBurst?: (weapon: number) => string | null;
  pow?: (text: string, x: number, y: number, z: number, big: boolean) => void;
  private hitToastT = 0;
  chatHook?: (id: number, nick: string, text: string, self: boolean) => boolean;
  /** "Meet here" ping from any player incl. ourselves (src/events draws the beacon). x/z in metres. */
  onPing?: (id: number, nick: string, x: number, z: number, label: string) => void;
  onQuest?: (id: number, nick: string, op: string, qid: string, data: unknown[]) => void;
  onFeed?: (m: unknown[]) => void;
  onScores?: (m: unknown[]) => void;
  private passengers = new Map<number, string>();

  /** set (ms timestamp) on the first welcome when others are online; main.ts consumes it */
  arrivePending = 0;

  constructor(private o: NetOptions) {
    this.id = loadIdentity();
    for (const l of o.world.features.lifts) this.liftTypes.set(l.id, l.type);
    this.remotes = new RemotePlayers(o.scene, o.world);
    this.chat = new ChatUi(o.hudRoot);
    this.chat.onSubmit = (t) => this.submit(t);
    this.chat.onClose = () => {
      o.controls.enabled = true;
      if (!this.watching) o.controls.lock(); // the webcams keep the mouse free
    };
    this.client = new NetClient(
      {
        welcome: (w) => {
          this.selfId = w.id;
          this.serverFx = typeof w.fx === "number" ? w.fx : 0;
          this.feedToken = readFeedToken(w.ft);
          const back = this.everOnline && w.room === this.welcomeRoom;
          const seen = back || w.room === this.chatSeenRoom;
          this.chatSeenRoom = "";
          this.welcomeRoom = w.room;
          this.resumed = !!w.re;
          clearTimeout(this.forgetT);
          if (!back) this.remotes.clear();
          if (typeof w.t === "number") this.remotes.clock(w.t);
          // back in the same room after a drop: keep everyone still here where they stand (no blink), drop the rest
          const here = new Set<number>();
          for (const p of w.players) {
            here.add(p.id);
            const had = this.remotes.map.get(p.id);
            const r = had?.nick === p.nick ? had : this.remotes.add(p.id, p.nick, p.look);
            if (r === had) (r.look = toLook(p.look)), r.retitle(p.look);
            if (p.s) r.push(sampleFrom(r === had && typeof w.t === "number" ? w.t : 0, p.s));
          }
          for (const id of [...this.remotes.map.keys()]) if (!here.has(id)) this.leaveRemote(id);
          if (w.nick !== this.id.nick && !this.client.watch) {
            this.id.nick = w.nick;
            saveIdentity(this.id);
          }
          this.lastSent = "";
          if (this.client.watch && this.watchCam) this.client.send(["v", this.watchCam]);
          for (const pk of w.parked ?? []) {
            const v = validParked(pk);
            if (v) this.onParked?.(0, v);
          }
          if (!this.everOnline && w.players.length) this.arrivePending = performance.now();
          // after a drop, show only what was said while we were away
          for (const [nick, text, at] of w.chat)
            if (!seen || (typeof at === "number" && at > this.lastChatAt)) this.chat.line("chat", text, nick, undefined, at ?? null);
          for (const [, , at] of w.chat) if (typeof at === "number") this.lastChatAt = Math.max(this.lastChatAt, at);
          this.everOnline = true;
          if (w.players.length && !back && !this.client.watch)
            this.chat.line(
              "sys",
              `${w.players.length} other ${w.players.length === 1 ? "skier is" : "skiers are"} here. Press ${voiceTakesT() ? "Enter" : "T"} to chat.`,
            );
        },
        join: (id, nick, look) => {
          if (this.remotes.map.get(id)?.nick === nick) return;
          this.remotes.add(id, nick, look);
          this.chat.line("sys", `${nick} arrived in Sirkka`);
        },
        leave: (id) => this.leaveRemote(id),
        states: (ms, list) => this.remotes.ingest(ms, list, this.selfId),
        chat: (id, nick, text, at) => {
          if (at !== undefined) this.lastChatAt = Math.max(this.lastChatAt, at);
          const r = this.remotes.map.get(id);
          this.chat.line("chat", text, nick, r ? nickColor(r.look.jacket.getHex()) : id === this.selfId ? nickColor(this.id.look[0]) : undefined, at ?? null);
          // a watcher's own line: nobody stands anywhere to say it
          if (this.client.watch && id === this.selfId) return;
          if (this.chatHook?.(id, nick, text, id === this.selfId)) return;
          if (id === this.selfId && o.avatar) {
            const root = o.avatar.root;
            const pos = new THREE.Vector3();
            if (root.visible && o.avatar.headAt) o.avatar.headAt(pos);
            else pos.copy(this.localChatPos).setY(this.localChatPos.y + 2.1);
            this.o.bubbles.say(text, pos, {
              who: nick,
              seconds: 5,
              worldBubble: true,
              speaker: this.selfId,
              follow: () => (root.visible && o.avatar?.headAt ? o.avatar.headAt(pos) : pos.copy(this.localChatPos).setY(this.localChatPos.y + 2.1)),
            });
          } else if (r?.cur) {
            if (!r.cur.interior && r.cur.mode !== "inside") this.sayRemoteChat(id, r, nick, text);
          } else if (r) {
            this.pendingRemoteChat.push({ id, remote: r, nick, text });
            if (this.pendingRemoteChat.length > 8) this.pendingRemoteChat.shift();
          }
        },
        look: (id, look) => {
          const r = this.remotes.map.get(id);
          if (r) (r.look = toLook(look)), r.retitle(look);
        },
        rename: (id, nick) => {
          if (id === this.selfId) {
            this.chat.line("sys", `You are now known as ${nick}`);
            this.id.nick = nick;
            saveIdentity(this.id);
            return;
          }
          const r = this.remotes.map.get(id);
          if (r) {
            this.chat.line("sys", `${r.nick} is now known as ${nick}`);
            r.rename(nick);
          }
        },
        notice: (_code, text) => this.chat.line("err", text),
        hit: (attacker, target, kind, ax, az, kmh) => this.onHit(attacker, target, kind, ax, az, kmh ?? 0),
        ping: (id, nick, x, z, label) => !this.client.watch && this.onPing?.(id, id === this.selfId ? "You" : nick, x, z, label),
        quest: (id, nick, op, qid, data) => !this.client.watch && this.onQuest?.(id, nick, op, qid, data),
        robbed: (id, nick) => this.onRobbed?.(id, nick),
        parked: (id, pk) => this.onParked?.(id, pk),
        shot: (id, weapon, ax, az, yaw, pitch) => this.onShot?.(id, weapon, ax, az, yaw, pitch),
        thrown: (id, item, x, y, z, vx, vy, vz) => this.onThrown?.(id, item, x, y, z, vx, vy, vz),
        loot: (id, nick, euros) => this.onLoot?.(id, nick, euros),
        invite: (id, nick, inv) => this.onInvite?.(id, nick, inv),
        inviteAnswer: (id, nick, ok) => this.onInviteAnswer?.(id, nick, ok),
        inviteWithdrawn: (id, act) => this.onInviteWithdrawn?.(id, act),
        status: (s, why) => this.onStatus(s, why),
        // a watcher is nobody: quest parties, map pings and feed news are for players
        viewers: (counts) => {
          this.viewers = counts;
        },
        feed: (m) => !this.client.watch && (m[0] === "s" ? this.onScores?.(m) : this.onFeed?.(m)),
      },
      () => [this.id.nick, this.wireLook()],
    );
    this.applyLook();
    if (o.titleSlot) this.mountTitle(o.titleSlot);
    if (location.search.includes("debug")) Object.assign(window, { __leviNet: this });
  }

  start(): void {
    if (this.started) return;
    if (this.client.watch) this.watch(false);
    this.started = true;
    if (this.id.online) this.client.start(new URLSearchParams(location.search).get("room") ?? undefined);
  }

  /** (watchers) viewers per camera id, as the room last said */
  viewers: Record<string, number> = {};
  private watchCam = "";

  /** (watchers) tell the room which camera we watch; said again after every reconnect */
  sendCam(id: string): void {
    this.watchCam = id;
    if (this.client.watch && this.client.isOnline) this.client.send(["v", id]);
  }

  /** a watcher can chat once the server relays it; a player who quit to the title still chats as a player */
  get canChat(): boolean {
    return this.client.isOnline && (!this.client.watch || !!(this.serverFx & FX_WATCH_CHAT));
  }

  /** open the chat input while watching the webcams (a player opens it from onKey) */
  openChat(): void {
    if (!this.watching || !this.canChat || this.chat.isOpen) return;
    this.o.controls.enabled = false;
    this.chat.open("");
  }

  /** connected only to watch (src/webcams): the others are drawn, and the room shows nobody for us */
  get watching(): boolean {
    return (this.client.watch && !this.started) || this.watchHeld;
  }

  /** watch the room from the title screen without joining it, or stop; a trip's start() ends a watch first */
  watch(on: boolean): void {
    // quit to the title but still in the room: stay connected and stand still where the trip ended
    if (this.started) {
      this.watchHeld = on;
      return;
    }
    if (on === this.client.watch) return;
    if (on) {
      if (!this.id.online) return;
      this.client.watch = true;
      this.client.start(new URLSearchParams(location.search).get("room") ?? undefined);
      return;
    }
    this.chatSeenRoom = this.client.room;
    this.client.stop();
    this.client.watch = false;
    this.viewers = {};
    this.watchCam = "";
    if (this.chat.isOpen) this.chat.close(false);
    // the trip that may follow arrives afresh: its welcome offers the taxi to the others again
    this.everOnline = false;
    this.arrivePending = 0;
  }

  sendNick(nick: string): void {
    this.id.nick = nick;
    if (this.client.isOnline) this.client.send(["n", nick]);
  }

  sendLook(): void {
    if (this.client.isOnline) this.client.send(["o", this.wireLook()]);
  }

  lookWire: ((w: WireLook) => WireLook) | null = null;
  private wireLook(): WireLook {
    return this.lookWire ? this.lookWire(this.id.look) : this.id.look;
  }

  get playerCount(): number {
    return this.client.isOnline ? this.remotes.map.size + 1 : 0;
  }

  onKey(code: string, e: KeyboardEvent, blocked: boolean): boolean {
    if (!this.started || this.chat.isOpen) return this.chat.isOpen;
    if (blocked) return false;
    const enter = code === "Enter" || code === "NumpadEnter";
    if ((code === "KeyT" && !voiceTakesT(e)) || enter || code === "Slash") {
      e.preventDefault();
      this.o.controls.enabled = false;
      this.o.controls.unlock();
      this.chat.open(code === "Slash" ? "/" : "");
      return true;
    }
    return false;
  }

  private leaveRemote(id: number): void {
    this.onParkedLeave?.(id);
    const r = this.remotes.map.get(id);
    if (r) this.chat.line("sys", `${r.nick} flew home`);
    this.remotes.remove(id);
  }

  private onStatus(s: NetStatus, why: string): void {
    if (s === "offline") {
      this.selfId = 0;
      const toast = () => {
        if (this.offlineToasted || this.client.status === "online") return;
        this.offlineToasted = true;
        this.o.toast({
          text: this.everOnline
            ? "Lost the connection to Sirkka. Reconnecting in the background…"
            : "Offline mode: the server is having a sauna break. Carry on solo, we'll keep trying.",
          kind: "info",
        });
      };
      // a short drop usually resumes before anyone notices: the others stay where they stood, and the room keeps
      // our place for as long, so only a drop that lasts is worth a toast and an empty village
      if (why === "stopped") {
        // the player turned online play off: nothing was lost, and turning it back on is a fresh arrival
        clearTimeout(this.offlineT);
        clearTimeout(this.forgetT);
        this.forgetT = 0;
        this.welcomeRoom = "";
        this.remotes.clear();
      } else if (!this.forgetT) {
        this.offlineT = window.setTimeout(toast, this.everOnline ? OFFLINE_TOAST_MS : 0);
        this.forgetT = window.setTimeout(() => {
          this.forgetT = 0;
          if (this.client.status !== "online") this.remotes.clear();
        }, RESUME_GRACE_MS);
      }
      if (why && why !== "stopped") console.info("[net] offline:", why);
    } else if (s === "online") {
      clearTimeout(this.offlineT);
      clearTimeout(this.forgetT);
      this.forgetT = 0;
      if (this.offlineToasted) this.o.toast({ text: "Back online! Other skiers are visible again.", kind: "good" });
      this.offlineToasted = false;
    }
  }

  private submit(raw: string): void {
    const t = raw.trim();
    if (t.startsWith("/")) return this.command(t);
    if (!this.client.isOnline) {
      this.chat.line("err", "You're offline: only the reindeer can hear you.");
      return;
    }
    this.client.send(["c", t]);
  }

  private command(t: string): void {
    const [cmd, ...rest] = t.slice(1).split(/\s+/);
    const arg = rest.join(" ");
    switch (cmd.toLowerCase()) {
      case "nick": {
        const n = cleanNick(arg);
        if (!n || n !== arg) return this.chat.line("err", `Usage: /nick NewName (2–${NICK_MAX} letters, digits, _ . -)`);
        this.id.nick = n;
        saveIdentity(this.id);
        if (this.client.isOnline) this.client.send(["n", n]);
        else this.chat.line("sys", `Nickname set to ${n}.`);
        return;
      }
      case "who": {
        if (!this.client.isOnline) return this.chat.line("sys", "Offline: it's just you (and a lot of reindeer).");
        const names = [
          this.id.nick + " (you)",
          ...[...this.remotes.map.values()].map((r) => r.nick + (r.cur && (r.cur.mode === "inside" || r.cur.interior) ? " (inside)" : "")),
        ];
        return this.chat.line("sys", `${names.length} online in ${this.client.room}: ${names.join(", ")}`);
      }
      case "room": {
        if (arg) {
          const r = cleanRoom(arg);
          if (!r) return this.chat.line("err", "Room names: a-z, 0-9 and -, up to 32 characters.");
          if (!this.id.online) return this.chat.line("err", "Turn on “Play online” first.");
          this.chat.line("sys", `Moving to room ${r}…`);
          this.remotes.clear();
          return this.client.switchRoom(r);
        }
        return this.chat.line(
          "sys",
          this.client.isOnline ? `You're in room ${this.client.room} (${this.playerCount}/${ROOM_CAP}). /room <name> to switch.` : "Offline mode.",
        );
      }
      case "help":
      case "?":
        return this.chat.line("sys", "/nick NewName · /who · /room [name] · T or Enter to chat, Esc to cancel");
      default:
        return this.chat.line("err", `Unknown command /${cmd}. Try /help`);
    }
  }

  strike(
    kind: (typeof SWING_KINDS)[number],
    px: number,
    pz: number,
    yaw: number,
    weapon = 0,
    reach = 0,
  ): { nick: string; x: number; y: number; z: number } | null {
    if (!this.client.isOnline) return null;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const range = (reach || (kind === "haymaker" ? 1.9 : kind === "shove" ? 1.5 : 1.6)) + 0.9;
    let best: { id: number; nick: string; x: number; y: number; z: number } | null = null;
    let bd = Infinity;
    for (const [id, r] of this.remotes.map) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      const dx = c.x - px,
        dz = c.z - pz;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      if (d > 0.4 && (dx * fx + dz * fz) / d < 0.25) continue;
      if (d < bd) {
        bd = d;
        best = { id, nick: r.nick, x: c.x, y: r.head.y, z: c.z };
      }
    }
    if (!best) return null;
    this.client.send(weapon && kind !== "shove" ? ["x", best.id, SWING_KINDS.indexOf(kind), ...xw(weapon)] : ["x", best.id, SWING_KINDS.indexOf(kind)]);
    return best;
  }

  /** Our swept limb touched remote player `id` (src/player/brawl.ts decided): tell the server (it checks range). */
  strikeId(id: number, kind: (typeof SWING_KINDS)[number], weapon = 0): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(weapon && kind !== "shove" ? ["x", id, SWING_KINDS.indexOf(kind), ...xw(weapon)] : ["x", id, SWING_KINDS.indexOf(kind)]);
  }

  strikeIndoor(
    kind: (typeof SWING_KINDS)[number],
    interior: string,
    px: number,
    pz: number,
    yaw: number,
    weapon = 0,
    reach = 0,
  ): { nick: string; x: number; y: number; z: number } | null {
    if (!this.client.isOnline) return null;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const range = (reach || (kind === "haymaker" ? 1.5 : kind === "shove" ? 1.2 : 1.3)) + 0.5;
    const id = interior.slice(0, 40).replace(/[^\w:.-]/g, "_");
    let best: { id: number; nick: string; x: number; y: number; z: number } | null = null;
    let bd = Infinity;
    for (const [rid, r] of this.remotes.map) {
      const c = r.cur;
      if (!c || c.interior !== id || c.mode !== "inside") continue;
      const dx = c.x - px,
        dz = c.z - pz;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      if (d > 0.4 && (dx * fx + dz * fz) / d < 0.3) continue;
      if (d < bd) {
        bd = d;
        best = { id: rid, nick: r.nick, x: c.x, y: c.y + 1.5, z: c.z };
      }
    }
    if (!best) return null;
    this.client.send(weapon && kind !== "shove" ? ["x", best.id, SWING_KINDS.indexOf(kind), ...xw(weapon)] : ["x", best.id, SWING_KINDS.indexOf(kind)]);
    return best;
  }

  /** Another player fired a gun (weapon index; their position; aim yaw / pitch in radians). */
  onShot?: (id: number, weapon: number, ax: number, az: number, yaw: number, pitch: number) => void;
  sendShot(weapon: number, yaw: number, pitch: number): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["b", weapon, Math.round(yaw * 1000), Math.round(pitch * 1000)]);
  }
  /** Our shot hit remote player `id` (the server checks range; the victim is knocked down). */
  shotHit(id: number, weapon: number): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["x", id, HIT_SHOT, ...xw(weapon)]);
  }

  onThrown?: (id: number, item: number, x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;
  sendThrow(item: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): boolean {
    if (!this.client.isOnline) return false;
    const cm = (v: number) => Math.round(v * 100);
    const sp = (v: number) => Math.max(-3000, Math.min(3000, Math.round(v * 100)));
    if (item > WEAPON_MAX && item < 30 && !(this.serverFx & FX_LOOT)) item = weaponWire(item) || 8;
    return this.client.send(["t", item, cm(x), cm(y), cm(z), sp(vx), sp(vy), sp(vz)]);
  }

  throwHit(id: number, weapon: number): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["x", id, HIT_THROW, ...xw(weapon)]);
  }

  rob(id: number): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["r", id]);
  }

  sendLoot(robber: number, euros: number): void {
    if (this.client.isOnline) this.client.send(["g", robber, Math.max(0, Math.round(euros))]);
  }

  /** Broadcast a "meet here" ping (metres). False when offline. Server rate-limits to 1 per 20 s. */
  sendQuest(op: string, qid: string, data: (number | string)[]): boolean {
    if (!this.client.isOnline) return false;
    const t = performance.now();
    this.questTok = Math.min(5.5, this.questTok + ((t - (this.questT || t)) / 1000) * 2.9);
    this.questT = t;
    if (this.questTok < 1) return false;
    this.questTok -= 1;
    return this.client.send(["q", op, qid, data]);
  }
  private questTok = 5.5;
  private questT = 0;

  onParked?: (id: number, p: WireParked) => void;
  onParkedLeave?: (id: number) => void;
  sendParked(p: WireParked): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["k", ...p]);
  }

  /** another player invited us (inv.x/z in cm) */
  onInvite?: (id: number, nick: string, inv: WireInvite) => void;
  onInviteAnswer?: (id: number, nick: string, ok: boolean) => void;
  /** invite player `to` (0 = everyone) to `act` at x/z (metres). False when offline. Server rate-limits. */
  sendInvite(to: number, act: string, x: number, z: number, interior: string, label: string, need: number): boolean {
    if (!this.client.isOnline) return false;
    const it = interior.slice(0, 40).replace(/[^\w:.-]/g, "_");
    return this.client.send(["v", to, act, Math.round(x * 100), Math.round(z * 100), it, label.slice(0, 40), Math.max(0, Math.min(9, Math.round(need)))]);
  }
  onInviteWithdrawn?: (id: number, act: string) => void;
  withdrawInvite(act: string): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["u", act]);
  }
  answerInvite(id: number, ok: boolean): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["y", id, ok ? 1 : 0]);
  }

  sendPing(x: number, z: number, label: string): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["p", Math.round(x * 100), Math.round(z * 100), label.slice(0, 40)]);
  }

  sendImpact(targetId: number, kind: typeof HIT_CAR | typeof HIT_SKI, kmh: number): boolean {
    if (!this.client.isOnline) return false;
    this.client.send(["x", targetId, kind, Math.max(0, Math.min(200, Math.round(kmh)))]);
    return true;
  }
  onImpactByPlayer?: (kind: typeof HIT_CAR | typeof HIT_SKI, nick: string, ax: number, az: number, kmh: number) => void;

  private onHit(attacker: number, target: number, kind: number, ax: number, az: number, kmh = 0): void {
    if (kind === HIT_CAR || kind === HIT_SKI) {
      const an = attacker === this.selfId ? this.id.nick : (this.remotes.map.get(attacker)?.nick ?? "Someone");
      if (target === this.selfId) this.onImpactByPlayer?.(kind, an, ax, az, kmh);
      else if (attacker !== this.selfId) {
        const r = this.remotes.map.get(target);
        if (r?.visible && r.cur) this.pow?.(kind === HIT_CAR ? "STRIKE!" : "YARD SALE!", r.cur.x, r.head.y, r.cur.z, true);
      }
      return;
    }
    const k = kind === HIT_SHOT ? "shot" : kind === HIT_THROW ? "throw" : (SWING_KINDS[kind] ?? "punch");
    const weapon = kind === 2 ? 0 : kmh;
    const an = attacker === this.selfId ? this.id.nick : (this.remotes.map.get(attacker)?.nick ?? "Someone");
    if (target === this.selfId) {
      this.onHitByPlayer?.(k, an, ax, az, weapon, attacker);
      if (performance.now() - this.hitToastT > 4000 && !weapon) {
        this.hitToastT = performance.now();
        this.o.toast({ text: `${an} ${k === "shove" ? "shoved" : k === "haymaker" ? "haymakered" : "punched"} you! Hit back with LMB.`, kind: "bad" });
      }
      return;
    }
    if (attacker === this.selfId) return;
    const r = this.remotes.map.get(target);
    const wb = k === "shot" ? "" : weapon ? this.weaponBurst?.(weapon) : null;
    if (r?.visible && r.cur)
      this.pow?.(wb ?? (k === "shove" ? "SHOVE!" : k === "haymaker" ? "KA-BOOM!" : "POW!"), r.cur.x, r.head.y, r.cur.z, k === "haymaker");
  }

  afterRemotes: (() => void) | null = null;

  setLocalCar(fn: (() => CarPose | null) | null): void {
    this.remotes.localCar = fn;
  }

  rideCar(id: number): CarPose | null {
    if (!this.client.isOnline) return null;
    const r = this.remotes.map.get(id);
    return r?.visible ? r.car : null;
  }

  /** Remote drivers whose car is within `range` m of (x, z), with the seats already taken. */
  rideOffers(x: number, z: number, range: number): RideOffer[] {
    const out: RideOffer[] = [];
    if (!this.client.isOnline) return out;
    for (const [id, r] of this.remotes.map) {
      const c = r.visible ? r.car : null;
      if (c && aiTaxiOnWire(c.kind, r.cur?.flags ?? 0)) continue;
      if (c && Math.abs(c.x - x) < range && Math.abs(c.z - z) < range) out.push({ id, nick: r.nick, car: c, used: this.seatsTaken(id) });
    }
    return out;
  }

  seatsTaken(driver: number): Set<number> {
    const used = new Set<number>();
    for (const r of this.remotes.map.values()) {
      const last = r.samples[r.samples.length - 1];
      if (last?.mode === "ride" && rideDriver(last.vcol) === driver) used.add(rideSeat(last.vcol));
    }
    return used;
  }

  private watchPassengers(s: SimState): void {
    const d = (s as SimState & { drive?: DriveState }).drive;
    const driving = s.player.mode === "drive" && !!d && d.current >= 0 && this.client.isOnline;
    const now = new Map<number, string>();
    if (driving) {
      for (const [id, r] of this.remotes.map) {
        const last = r.samples[r.samples.length - 1];
        if (last?.mode === "ride" && rideDriver(last.vcol) === this.selfId) now.set(id, r.nick);
      }
      for (const [id, nick] of now) if (!this.passengers.has(id)) this.o.toast({ text: `${nick} hopped in. Drive nicely. (Or don't.)`, kind: "good" });
      for (const [id, nick] of this.passengers)
        if (!now.has(id)) {
          const fast = Math.abs(d.vehicles.find((q) => q.id === d.current)?.speed ?? 0) > 4.2;
          this.o.toast({
            text: !this.remotes.map.has(id) ? `${nick} vanished from the passenger seat.` : fast ? `${nick} jumped out of the moving car!` : `${nick} got out.`,
            kind: "info",
          });
        }
    }
    this.passengers = now;
  }

  /** Snapshot of the local player in wire format. */
  private localWire(s: SimState): WireState {
    const p = s.player;
    let x = p.x,
      y = p.y,
      z = p.z,
      yaw = p.yaw;
    let mode = MODES.indexOf(p.mode as (typeof MODES)[number]);
    if (mode < 0) mode = 0;
    let veh = 0,
      vcol = 0;
    const d = (s as SimState & { drive?: DriveState }).drive;
    if (d && d.current >= 0) {
      const v = d.vehicles.find((q) => q.id === d.current);
      if (v) {
        x = v.x;
        y = v.y;
        z = v.z;
        yaw = v.yaw;
        mode = MODES.indexOf("drive");
        veh = VEHICLES.indexOf(v.kind) + 1;
        vcol = new THREE.Color(v.color).getHex();
      }
    }
    if (d?.taxi?.phase === "riding" && d.current < 0 && p.mode === "drive") {
      x = d.taxi.x;
      y = p.y;
      z = d.taxi.z;
      yaw = d.taxi.yaw;
      mode = MODES.indexOf("drive");
      veh = VEHICLES.indexOf("taxi") + 1;
      vcol = 0x111214;
    }
    const taxiRide = d?.taxi?.phase === "riding" && d.current < 0 && p.mode === "drive";
    let rideSpeed = -1;
    if (d?.ride && p.mode === "drive" && d.current < 0) {
      mode = MODES.indexOf("ride");
      veh = 0;
      vcol = rideCode(d.ride.driver, d.ride.seat);
      yaw = d.ride.yaw;
      rideSpeed = Math.abs(d.ride.speed);
    }
    let flags = 0;
    if (taxiRide) flags |= F.taxiRide;
    if (p.grounded) flags |= F.grounded;
    if (p.tuck || (p.mode === "ski" && p.jumpCharge)) flags |= F.tuck;
    if (p.plough) flags |= F.plough;
    if (s.stats.hasSkis && !(p.mode === "walk" && skisAway(s)) && !(p.mode === "crashed" && !p.fallWearingSkis)) {
      flags |= F.hasSkis;
      if (onBoard(s)) flags |= F.board;
    }
    if (s.carry?.hand) flags |= F.cup;
    if (p.mode === "lift" && p.liftId) {
      const lt = this.liftTypes.get(p.liftId) ?? "chair_lift";
      if (lt === "chair_lift" || lt === "gondola" || lt === "other") flags |= F.seated;
      if (lt === "gondola") flags |= F.gondola;
    }
    if (p.mode === "crashed" && (p.fall ? p.fall.phase === 2 : p.crashT < 0.9)) flags |= F.gettingUp;
    if (p.mode === "crashed" && p.fall && !p.fall.back) flags |= F.tuck;
    if (p.mode === "ski" && p.butt) flags |= F.seated;
    if (p.mode === "walk" && p.bench) {
      flags |= F.seated;
      if (isHotTubSeat(p.bench.key)) flags |= F.bathing;
    }
    if (p.mode === "ski" && !s.interior && p.pole !== undefined && p.grounded && !p.butt) flags |= F.pole;
    const b = s.brawl;
    if (b && (!s.interior || p.mode === "inside")) {
      // swing / down bits indoors too (bits 13-15 don't clash with the indoor ones)
      if (b.swing) flags |= [F.swingA, F.swingB, F.swingA | F.swingB][SWING_KINDS.indexOf(b.swing.kind)] ?? 0;
      if (b.downT <= 0)
        flags |= moveBits(
          b.swing
            ? b.swing.move
              ? MOVES[b.swing.move].code
              : 0
            : b.dodge
              ? STANCE.dodge
              : (b.guard ?? 0) > 0.5
                ? STANCE.guard
                : (b.groggy ?? 0) > 0.55
                  ? STANCE.groggy
                  : 0,
          p.mode === "inside",
        );
      if (b.downT > 0) {
        flags |= F.down;
        if (b.downT < downGetUp(b.downTotal)) flags |= F.gettingUp;
        if (b.downBack === false) flags = (flags & ~(F.tuck | F.plough)) | F.tuck | (b.downHands ? F.plough : 0);
        else flags &= ~(F.tuck | F.plough);
      }
    }
    const interior = (s.interior?.id ?? "").slice(0, 40).replace(/[^\w:.-]/g, "_");
    const it = s.interior;
    if (it && interior) {
      x = it.x;
      y = it.y;
      z = it.z;
      yaw = it.yaw;
      mode = MODES.indexOf("inside");
      if (it.seat >= 0) flags |= F.seated;
      if (s.brawl?.eject) flags |= F.carried;
      flags |= this.interiorFlags?.() ?? 0;
    }
    flags |= this.emoteBits?.() ?? 0;
    if (veh && !interior) flags |= this.crashBits?.() ?? 0;
    flags |= this.weaponBits?.() ?? 0;
    flags |= this.lampBits?.() ?? 0;
    if (!(this.serverFx & FX_LOOT)) flags &= ~(LOOT_EXT_MASK | LAMP_BIT);
    if (!(this.serverFx & FX_EMOTE_EXT)) flags &= ~EMOTE_EXT_BIT;
    // on XC skis: technique / stroke pace / sink in vcol (protocol.ts xcToWire; free in ski mode)
    if (p.mode === "ski" && !veh && !interior && s.stats.xcSkis && s.stats.hasSkis && !p.butt && s.xc)
      vcol = xcToWire(s.xc.tech, s.stats.xcSkis === "skate", s.xc.period, s.xc.sink);
    if (p.mode === "walk" && !veh && !interior) vcol = this.mountBits?.() || vcol;
    if ((p.mode === "walk" || p.mode === "crashed") && !veh && !interior && !vcol) vcol = climbToWire(p);
    if ((p.mode === "walk" || (p.mode === "ski" && p.butt)) && !veh && !interior) vcol = this.sledBits?.() || vcol;
    if (p.mode === "ski" && !p.butt && !veh && !interior) vcol = this.towBits?.() || vcol;
    if ((p.mode === "walk" || p.mode === "ski") && !veh && !interior && !vcol) vcol = this.joinBits?.() || 0; // only into an empty vcol: never over XC / reindeer / climb / sled codes
    return [
      Math.round(x * 100),
      Math.round(y * 100),
      Math.round(z * 100),
      yawToWire(yaw),
      mode,
      Math.round(Math.min(300, Math.abs(veh ? (d?.vehicles.find((q) => q.id === d.current)?.speed ?? 0) : rideSpeed >= 0 ? rideSpeed : p.speed)) * 100),
      Math.round(Math.max(0, Math.min(100, s.stats.intox))),
      flags,
      Math.round(Math.max(-1, Math.min(1, p.steer)) * 100),
      veh,
      vcol,
      interior,
    ];
  }

  update(dt: number, s: SimState, camera: THREE.Camera, time: number): void {
    const now = performance.now();
    this.localChatPos.set(s.player.x, s.player.y, s.player.z);
    const drive = (s as SimState & { drive?: DriveState }).drive;
    if (drive && drive.current >= 0) {
      const vehicle = drive.vehicles.find((v) => v.id === drive.current);
      if (vehicle) this.localChatPos.set(vehicle.x, vehicle.y, vehicle.z);
    }
    if (this.started && this.client.isOnline && !this.holdSend && !this.watchHeld) {
      this.sendT += dt * 1000;
      if (this.sendT >= SEND_MS) {
        this.sendT = Math.min(this.sendT - SEND_MS, SEND_MS);
        const w = this.localWire(s);
        const key = JSON.stringify(w);
        if (key !== this.lastSent || now - this.lastSentAt > KEEPALIVE_MS) {
          this.client.send(["s", ...w]);
          this.lastSent = key;
          this.lastSentAt = now;
        }
      }
    }
    // a player who quit to the title from indoors still has an indoor state: the webcams look outside
    const localHidden = (s.player.mode === "inside" || !!s.interior) && !this.watching;
    this.remotes.update(dt, time, camera, hourOfDay(s), localHidden);
    this.flushRemoteChat();
    this.afterRemotes?.();
    this.watchPassengers(s);

    this.hudT += dt;
    if (this.hudT > 0.25) {
      this.hudT = 0;
      const st = this.client.status;
      const text = st === "online" ? `🟢 ${this.playerCount} online` : st === "connecting" ? "🟡 Connecting…" : "⚪ Offline mode";
      this.chat.setStatus(text, this.started && st === "online" && this.playerCount > 1);
    }
  }

  private sayRemoteChat(id: number, r: RemotePlayer, nick: string, text: string): void {
    const sceneGeneration = r.sceneGeneration;
    const pos = r.head.clone();
    this.o.bubbles.say(text, pos, {
      who: nick,
      seconds: 5,
      worldBubble: true,
      speaker: id,
      follow: () => {
        if (r.sceneGeneration !== sceneGeneration || this.remotes.map.get(id) !== r || !r.cur || r.cur.interior || r.cur.mode === "inside") return null;
        return pos.copy(r.visible ? r.head : r.cur).setY((r.visible ? r.head.y : r.cur.y) + 0.15);
      },
    });
  }

  private flushRemoteChat(): void {
    for (let i = 0; i < this.pendingRemoteChat.length; i++) {
      const pending = this.pendingRemoteChat[i];
      const r = this.remotes.map.get(pending.id);
      if (!r || r !== pending.remote) {
        this.pendingRemoteChat.splice(i, 1);
        i--;
        continue;
      }
      if (!r.cur) continue;
      this.pendingRemoteChat.splice(i, 1);
      i--;
      if (!r.cur.interior && r.cur.mode !== "inside") this.sayRemoteChat(pending.id, r, pending.nick, pending.text);
    }
  }

  private applyLook(): void {
    const av = this.o.avatar as { look?: Look } | undefined;
    if (!av?.look) return;
    const l = toLook(this.id.look);
    for (const k of ["jacket", "pants", "hat", "scarf", "skin", "gear"] as const) av.look[k] = l[k];
    av.look.hatType = l.hatType;
  }

  private mountTitle(slot: HTMLElement): void {
    const box = document.createElement("div");
    box.className = "panel net-title";
    const nickIn = document.createElement("input");
    nickIn.type = "text";
    nickIn.maxLength = NICK_MAX;
    nickIn.value = this.id.nick;
    nickIn.title = `Nickname: ${2}–${NICK_MAX} letters, digits, _ . -`;
    const btn = (label: string, title: string) => {
      const b = document.createElement("button");
      b.className = "btn mini";
      b.type = "button";
      b.textContent = label;
      b.title = title;
      return b;
    };
    const dice = btn("Random", "Random name");
    const sw = document.createElement("span");
    sw.className = "sw";
    const outfit = btn("Outfit", "Shuffle your outfit colours");
    const paintSw = () => {
      sw.replaceChildren(
        ...[this.id.look[0], this.id.look[1], this.id.look[2]].map((c) => {
          const i = document.createElement("i");
          i.style.background = hex(c);
          return i;
        }),
      );
    };
    paintSw();
    const lab = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = this.id.online;
    lab.append(cb, document.createTextNode("Play online"));
    const nickLab = document.createElement("span");
    nickLab.textContent = "Nickname";
    box.append(nickLab, nickIn, dice, outfit, sw, lab);
    slot.append(box);

    // Don't let clicks / keys reach the title screen or the game controls.
    for (const ev of ["click", "mousedown", "pointerdown", "keydown"]) box.addEventListener(ev, (e) => e.stopPropagation());
    nickIn.addEventListener("input", () => {
      const n = cleanNick(nickIn.value);
      const ok = !!n && n === nickIn.value;
      nickIn.classList.toggle("bad", !ok);
      if (ok) {
        this.id.nick = n;
        saveIdentity(this.id);
      }
    });
    dice.addEventListener("click", () => {
      this.id.nick = nickIn.value = randomNick();
      nickIn.classList.remove("bad");
      saveIdentity(this.id);
    });
    outfit.addEventListener("click", () => {
      this.id.look = randomLook() as WireLook;
      saveIdentity(this.id);
      paintSw();
      this.applyLook();
    });
    cb.addEventListener("change", () => {
      this.id.online = cb.checked;
      saveIdentity(this.id);
      if (this.started) {
        if (cb.checked) this.client.start();
        else this.client.stop();
      }
    });
  }
}
