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
import { skisAway } from "../sim/skiStash"; // (skistash)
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
import { loadIdentity, randomLook, randomNick, saveIdentity, toLook, type Identity } from "./identity";
import { HIT_SHOT, HIT_THROW, validParked, type WireParked } from "./protocol";
import { FX_LOOT, LAMP_BIT, LOOT_EXT_MASK, WEAPON_MAX, weaponWire } from "./protocol"; // (loot)

/** (loot) a weapon index for an "x" message: the wire-safe look-alike, plus the found weapon's own index after it */
const xw = (weapon: number): number[] => (weapon > WEAPON_MAX ? [weaponWire(weapon), weapon] : [weapon]);
import type { WireInvite } from "./protocol"; // (social)
import { xcToWire } from "./protocol"; // (xc)
import { readFeedToken } from "./feedProto";
import { XC_ENABLED } from "../flags";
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
import { MOVES, STANCE, moveBits } from "../combat/moves"; // (fight2)
import { climbToWire } from "../player/climbPose"; // (climb)
import { CLIMB_ENABLED } from "../flags";
import { voiceTakesT } from "../voice/flag"; // (voice)
import { isHotTubSeat } from "../world/seats";

/** A remote driver you could hop in with (src/drive target picking). */
export interface RideOffer {
  id: number;
  nick: string;
  car: CarPose;
  /** passenger seats already taken (as seen from the remote passengers' states) */
  used: Set<number>;
}

export interface NetOptions {
  scene: THREE.Scene;
  world: World;
  hudRoot: HTMLElement;
  bubbles: Bubbles;
  controls: Controls;
  toast: (t: Toast) => void;
  /** Element on the title screen where the nickname / online controls go. */
  titleSlot?: HTMLElement | null;
  /** The local Avatar: its colours are set to the chosen outfit. */
  avatar?: { root: THREE.Object3D; headAt?: (out: THREE.Vector3) => THREE.Vector3 };
}

const SEND_MS = 100;
const KEEPALIVE_MS = 20_000;
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
const _hsl = { h: 0, s: 0, l: 0 };
/** Readable chat colour from an outfit colour (lifted out of the dark). */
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
  /** (spawnsel) true = joined but don't send our state yet (the "near players" start is still placing us) */
  holdSend = false;
  private started = false;
  private sendT = 0;
  private lastSent = "";
  private lastSentAt = 0;
  private liftTypes = new Map<string, string>();
  private localChatPos = new THREE.Vector3();
  private pendingRemoteChat: { id: number; remote: RemotePlayer; nick: string; text: string }[] = [];
  private everOnline = false;
  private offlineToasted = false;
  private hudT = 0;
  /** Extra F.* bits while inside an interior (dance / sing / ...), provided by src/interiors. */
  interiorFlags?: () => number;
  /** Emote bits for WireState.flags (src/player/wheels.ts), indoors and out. */
  emoteBits?: () => number;
  /** held improvised weapon bits (src/player/crime.ts, combat/weapons.ts weaponToBits) */
  weaponBits?: () => number;
  /** (loot) headlamp bit (LAMP_BIT) for the state flags */
  lampBits?: () => number;
  /** (loot) capability bits of the server we're connected to (Welcome.fx; 0 = an older server) */
  serverFx = 0;
  /** this connection's Frostagram feed token (Welcome.ft; "" from an older server), sent with tagged posts */
  feedToken = "";
  /** (crash) car damage / rollover bits while driving (src/drive/crash.ts; F.carDmgA/B, F.carFlip) */
  crashBits?: () => number;
  /** (ride) riding a reindeer: WireState.vcol code in mode "walk" (protocol.ts mountToWire; src/player/reindeerRide.ts), 0 = not riding */
  mountBits?: () => number;
  /** (sled) on / carrying a sled: WireState.vcol code in mode "ski" (seated) / "walk" (src/sledhill/wire.ts, SLED_TAG 0x600000), 0 = none */
  sledBits?: () => number;
  /** (join) bus passenger / torch / sparkler / lying in the snow: JOIN_TAG 0x100000 code (src/bus/wire.ts), only when no other vcol code is set; 0 = none */
  joinBits?: () => number;
  /** Another player hit us (src/player/brawl turns this into a getHit command). */
  onHitByPlayer?: (
    kind: (typeof SWING_KINDS)[number] | "throw" | "shot",
    nick: string,
    ax: number,
    az: number,
    weapon: number,
    /** (fight2) */ attacker?: number,
  ) => void;
  /** Someone is robbing us while we're down (src/player/crime.ts answers with sendLoot). */
  onRobbed?: (robber: number, nick: string) => void;
  /** The player we robbed handed over euros. */
  onLoot?: (victim: number, nick: string, euros: number) => void;
  /** Weapon hit text for the POW over a remote victim (src/player/crime.ts). */
  weaponBurst?: (weapon: number) => string | null;
  /** Comic POW at a world point + sound (NpcSystem.pow), for fights between other players. */
  pow?: (text: string, x: number, y: number, z: number, big: boolean) => void;
  private hitToastT = 0;
  /** Chat bubble override (interiors draw their own); return true when handled. */
  chatHook?: (id: number, nick: string, text: string, self: boolean) => boolean;
  /** "Meet here" ping from any player incl. ourselves (src/events draws the beacon). x/z in metres. */
  onPing?: (id: number, nick: string, x: number, z: number, label: string) => void;
  /** relayed quest / co-op messages (src/quests/coop.ts); nick is the sender's */
  onQuest?: (id: number, nick: string, op: string, qid: string, data: unknown[]) => void;
  /** (feed) Frostagram push from the room (src/player/frostafeed.ts) */
  onFeed?: (m: unknown[]) => void;
  /** (scores) leaderboard push from the room, sent with the feed's "F" tag: ["s", board, nick, value, period] (src/scores) */
  onScores?: (m: unknown[]) => void;
  /** remote passengers in the local player's car (id -> nick), for "hopped in" / "jumped out" toasts */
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
      o.controls.lock();
    };
    this.client = new NetClient(
      {
        welcome: (w) => {
          this.selfId = w.id;
          this.serverFx = typeof w.fx === "number" ? w.fx : 0; // (loot) what this server understands
          this.feedToken = readFeedToken(w.ft);
          this.remotes.clear();
          if (typeof w.t === "number") this.remotes.clock(w.t); // (clock) seed the server clock (shared world time)
          for (const p of w.players) {
            const r = this.remotes.add(p.id, p.nick, p.look);
            if (p.s) r.push(sampleFrom(0, p.s));
          }
          if (w.nick !== this.id.nick) {
            this.id.nick = w.nick;
            saveIdentity(this.id);
          }
          this.lastSent = "";
          // (netsync) parked cars other players knocked about before we arrived
          for (const pk of w.parked ?? []) {
            const v = validParked(pk);
            if (v) this.onParked?.(0, v);
          }
          // first connect this session with company online: main.ts drives us over by taxi
          if (!this.everOnline && w.players.length) this.arrivePending = performance.now();
          if (!this.everOnline) for (const [nick, text, at] of w.chat) this.chat.line("chat", text, nick, undefined, at ?? null); // (chatts) server send time; none in old history = no stamp
          this.everOnline = true;
          // (minhud) only worth a line when somebody is there to talk to
          if (w.players.length)
            this.chat.line(
              "sys",
              `${w.players.length} other ${w.players.length === 1 ? "skier is" : "skiers are"} here. Press ${voiceTakesT() ? "Enter" : "T"} to chat.`,
            ); // (voice) Enter when T is push-to-talk
        },
        join: (id, nick, look) => {
          // (mpsync) same id + nick again = they reconnected (the room replaced their stale socket): keep the avatar
          if (this.remotes.map.get(id)?.nick === nick) return;
          this.remotes.add(id, nick, look);
          this.chat.line("sys", `${nick} arrived in Sirkka`);
        },
        leave: (id) => {
          this.onParkedLeave?.(id);
          const r = this.remotes.map.get(id);
          if (r) this.chat.line("sys", `${r.nick} flew home`);
          this.remotes.remove(id);
        },
        states: (ms, list) => this.remotes.ingest(ms, list, this.selfId),
        chat: (id, nick, text, at) => {
          const r = this.remotes.map.get(id);
          this.chat.line("chat", text, nick, r ? nickColor(r.look.jacket.getHex()) : id === this.selfId ? nickColor(this.id.look[0]) : undefined, at ?? null); // (chatts) server send time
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
          // (profiles) another player changed outfit
          const r = this.remotes.map.get(id);
          if (r) r.look = toLook(look);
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
        ping: (id, nick, x, z, label) => this.onPing?.(id, id === this.selfId ? "You" : nick, x, z, label),
        quest: (id, nick, op, qid, data) => this.onQuest?.(id, nick, op, qid, data),
        robbed: (id, nick) => this.onRobbed?.(id, nick),
        parked: (id, pk) => this.onParked?.(id, pk), // (netsync)
        shot: (id, weapon, ax, az, yaw, pitch) => this.onShot?.(id, weapon, ax, az, yaw, pitch), // (guns)
        thrown: (id, item, x, y, z, vx, vy, vz) => this.onThrown?.(id, item, x, y, z, vx, vy, vz), // (throw)
        loot: (id, nick, euros) => this.onLoot?.(id, nick, euros),
        invite: (id, nick, inv) => this.onInvite?.(id, nick, inv), // (social)
        inviteAnswer: (id, nick, ok) => this.onInviteAnswer?.(id, nick, ok), // (social)
        inviteWithdrawn: (id, act) => this.onInviteWithdrawn?.(id, act), // (social)
        status: (s, why) => this.onStatus(s, why),
        feed: (m) => (m[0] === "s" ? this.onScores?.(m) : this.onFeed?.(m)), // (feed) (scores) "s" = a leaderboard push
      },
      () => [this.id.nick, this.wireLook()], // (coat) wireLook: + the "jacket in the narikka" bit
    );
    this.applyLook();
    if (o.titleSlot) this.mountTitle(o.titleSlot);
    if (location.search.includes("debug")) Object.assign(window, { __leviNet: this });
  }

  /** Call once the player is in the game (after the intro). */
  start(): void {
    if (this.started) return;
    this.started = true;
    if (this.id.online) this.client.start(new URLSearchParams(location.search).get("room") ?? undefined);
    // (minhud) no "single-player trip" line: you chose that on the title screen
  }

  /** (profiles) switched character: take the new name (renamed in the room when online; the server may make it unique) */
  sendNick(nick: string): void {
    this.id.nick = nick;
    if (this.client.isOnline) this.client.send(["n", nick]);
  }

  /** (profiles) tell the room our outfit changed (this.id.look); no-op offline (the next hello carries it) */
  sendLook(): void {
    if (this.client.isOnline) this.client.send(["o", this.wireLook()]); // (coat)
  }

  /** (coat) outgoing look filter (src/player/coatCheck.ts adds the jacket-off bit); identity.look stays untouched */
  lookWire: ((w: WireLook) => WireLook) | null = null;
  private wireLook(): WireLook {
    return this.lookWire ? this.lookWire(this.id.look) : this.id.look;
  }

  get playerCount(): number {
    return this.client.isOnline ? this.remotes.map.size + 1 : 0;
  }

  /** Returns true if the key was consumed (chat opened). */
  onKey(code: string, e: KeyboardEvent, blocked: boolean): boolean {
    if (!this.started || this.chat.isOpen) return this.chat.isOpen;
    if (blocked) return false;
    const enter = code === "Enter" || code === "NumpadEnter";
    if ((code === "KeyT" && !voiceTakesT(e)) || enter || code === "Slash") {
      // (voice) with voice chat in the game, T = hold to talk (chat: Enter or /)
      e.preventDefault();
      this.o.controls.enabled = false;
      this.o.controls.unlock();
      this.chat.open(code === "Slash" ? "/" : "");
      return true;
    }
    return false;
  }

  private onStatus(s: NetStatus, why: string): void {
    if (s === "offline") {
      this.remotes.clear();
      this.selfId = 0;
      if (!this.offlineToasted) {
        this.offlineToasted = true;
        this.o.toast({
          text: this.everOnline
            ? "Lost the connection to Sirkka. Reconnecting in the background…"
            : "Offline mode: the server is having a sauna break. Carry on solo, we'll keep trying.",
          kind: "info",
        });
      }
      if (why && why !== "stopped") console.info("[net] offline:", why);
    } else if (s === "online") {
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

  /**
   * The local player's swing reached its impact frame: is a remote player in the cone in front of us?
   * If so, tell the server (which checks distance and relays to everyone) and return the victim.
   */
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
    const range = (reach || (kind === "haymaker" ? 1.9 : kind === "shove" ? 1.5 : 1.6)) + 0.9; // + lag slack (remotes are drawn ~0.1 s late)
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
    this.client.send(weapon && kind !== "shove" ? ["x", best.id, SWING_KINDS.indexOf(kind), ...xw(weapon)] : ["x", best.id, SWING_KINDS.indexOf(kind)]); // (loot) xw
    return best;
  }

  /** (fight2) Our swept limb touched remote player `id` (src/player/brawl.ts decided): tell the server (it checks range). */
  strikeId(id: number, kind: (typeof SWING_KINDS)[number], weapon = 0): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(weapon && kind !== "shove" ? ["x", id, SWING_KINDS.indexOf(kind), ...xw(weapon)] : ["x", id, SWING_KINDS.indexOf(kind)]); // (loot) xw
  }

  /**
   * (barfight) A swing inside an interior: the nearest other player in the same room (interior-local
   * positions, same layout for everyone) in front of us. The server checks both are in that room.
   */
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
    this.client.send(weapon && kind !== "shove" ? ["x", best.id, SWING_KINDS.indexOf(kind), ...xw(weapon)] : ["x", best.id, SWING_KINDS.indexOf(kind)]); // (loot) xw
    return best;
  }

  // ---------------------------------------------------------------- (guns) src/player/guns.ts

  /** Another player fired a gun (weapon index; their position; aim yaw / pitch in radians). */
  onShot?: (id: number, weapon: number, ax: number, az: number, yaw: number, pitch: number) => void;
  /** We fired a gun: the others see the flash and hear the bang. */
  sendShot(weapon: number, yaw: number, pitch: number): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["b", weapon, Math.round(yaw * 1000), Math.round(pitch * 1000)]);
  }
  /** Our shot hit remote player `id` (the server checks range; the victim is knocked down). */
  shotHit(id: number, weapon: number): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["x", id, HIT_SHOT, ...xw(weapon)]); // (loot) xw
  }

  /** (throw) another player threw something (src/player/throwables.ts flies a copy of it). */
  onThrown?: (id: number, item: number, x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;
  /** (throw) we threw something: launch point (m; interior-local inside) and velocity (m/s). */
  sendThrow(item: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): boolean {
    if (!this.client.isOnline) return false;
    const cm = (v: number) => Math.round(v * 100);
    const sp = (v: number) => Math.max(-3000, Math.min(3000, Math.round(v * 100)));
    if (item > WEAPON_MAX && item < 30 && !(this.serverFx & FX_LOOT)) item = weaponWire(item) || 8; // (loot) an older server: the look-alike
    return this.client.send(["t", item, cm(x), cm(y), cm(z), sp(vx), sp(vy), sp(vz)]);
  }

  /** A thrown snowball / bottle (weapon index) hit remote player `id`. */
  throwHit(id: number, weapon: number): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["x", id, HIT_THROW, ...xw(weapon)]); // (loot) xw
  }

  /** Rob a knocked-down remote player (the server checks they're down and close; they answer with euros). */
  rob(id: number): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["r", id]);
  }

  /** Our answer to a robbery: hand `euros` to the robber. */
  sendLoot(robber: number, euros: number): void {
    if (this.client.isOnline) this.client.send(["g", robber, Math.max(0, Math.round(euros))]);
  }

  /**
   * The local player ran a remote player over (kind HIT_CAR) / skied into them (HIT_SKI): tell the server,
   * which checks modes + distance and relays to everyone (the victim applies the knockdown).
   */
  /** Broadcast a "meet here" ping (metres). False when offline. Server rate-limits to 1 per 20 s. */
  /** Broadcast a quest / co-op message (src/quests). False when offline. Server rate-limits (3/s). */
  sendQuest(op: string, qid: string, data: (number | string)[]): boolean {
    if (!this.client.isOnline) return false;
    // (freeze) one budget for every quest-relay user (snowball, knock, npcsit, social, ...), a little under the room's
    // 3/s burst 6 (worker/room.ts): over it the server drops the message AND counts a strike (300 = disconnected)
    const t = performance.now();
    this.questTok = Math.min(5.5, this.questTok + ((t - (this.questT || t)) / 1000) * 2.9);
    this.questT = t;
    if (this.questTok < 1) return false;
    this.questTok -= 1;
    return this.client.send(["q", op, qid, data]);
  }
  private questTok = 5.5; // (freeze)
  private questT = 0; // (freeze)

  /** (netsync) parked car poses from other players (src/net/parkedSync.ts); id 0 = from the room's memory on join */
  onParked?: (id: number, p: WireParked) => void;
  /** A remote driver's left-behind car claim expires with that connection, even against an older room. */
  onParkedLeave?: (id: number) => void;
  /** (netsync) broadcast a parked car pose our sim produced (src/net/parkedSync.ts). False when offline. */
  sendParked(p: WireParked): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["k", ...p]);
  }

  // ---------------------------------------------------------------- (social) "do it together" invites (src/social)
  /** (social) another player invited us (inv.x/z in cm) */
  onInvite?: (id: number, nick: string, inv: WireInvite) => void;
  /** (social) someone answered our invite */
  onInviteAnswer?: (id: number, nick: string, ok: boolean) => void;
  /** (social) invite player `to` (0 = everyone) to `act` at x/z (metres). False when offline. Server rate-limits. */
  sendInvite(to: number, act: string, x: number, z: number, interior: string, label: string, need: number): boolean {
    if (!this.client.isOnline) return false;
    const it = interior.slice(0, 40).replace(/[^\w:.-]/g, "_");
    return this.client.send(["v", to, act, Math.round(x * 100), Math.round(z * 100), it, label.slice(0, 40), Math.max(0, Math.min(9, Math.round(need)))]);
  }
  /** (social) an invite we hold was withdrawn by its sender */
  onInviteWithdrawn?: (id: number, act: string) => void;
  /** (social) withdraw our open invites for `act`. */
  withdrawInvite(act: string): boolean {
    if (!this.client.isOnline) return false;
    return this.client.send(["u", act]);
  }
  /** (social) answer an invite from player `id`. */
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
  /** A remote player ran us over / skied into us (src/drive/impacts.ts knocks the local player down). */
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
    const weapon = kind === 2 ? 0 : kmh; // swings / throws carry the improvised weapon index here
    const an = attacker === this.selfId ? this.id.nick : (this.remotes.map.get(attacker)?.nick ?? "Someone");
    if (target === this.selfId) {
      this.onHitByPlayer?.(k, an, ax, az, weapon, attacker); // (fight2) attacker id: its move code / wind-up timing (src/player/brawl.ts)
      if (performance.now() - this.hitToastT > 4000 && !weapon) {
        this.hitToastT = performance.now();
        this.o.toast({ text: `${an} ${k === "shove" ? "shoved" : k === "haymaker" ? "haymakered" : "punched"} you! Hit back with LMB.`, kind: "bad" });
      }
      return;
    }
    if (attacker === this.selfId) return; // drawn locally already
    const r = this.remotes.map.get(target);
    const wb = k === "shot" ? "" : weapon ? this.weaponBurst?.(weapon) : null; // (guns) no comic text for a gunshot
    if (r?.visible && r.cur)
      this.pow?.(wb ?? (k === "shove" ? "SHOVE!" : k === "haymaker" ? "KA-BOOM!" : "POW!"), r.cur.x, r.head.y, r.cur.z, k === "haymaker");
  }

  // ---------------------------------------------------------------- riding together (src/drive uses these)

  /** (passfix) run right after the remote players moved this frame (src/drive seats our passenger body in their car) */
  afterRemotes: (() => void) | null = null;

  /** The local player's rendered car (set by src/drive), so remote passengers are drawn in it. */
  setLocalCar(fn: (() => CarPose | null) | null): void {
    this.remotes.localCar = fn;
  }

  /** A remote player's car this frame (null if they are not driving / not visible / unknown). */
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

  /** Seats other passengers have claimed in this driver's vehicle (from their latest states). */
  seatsTaken(driver: number): Set<number> {
    const used = new Set<number>();
    for (const r of this.remotes.map.values()) {
      const last = r.samples[r.samples.length - 1];
      if (last?.mode === "ride" && rideDriver(last.vcol) === driver) used.add(rideSeat(last.vcol));
    }
    return used;
  }

  /** Toast the driver when remote players hop in / out of the local car. */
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
      // passenger: own seat position + who we ride with (receivers sit us in the driver's car)
      mode = MODES.indexOf("ride");
      veh = 0;
      vcol = rideCode(d.ride.driver, d.ride.seat);
      yaw = d.ride.yaw;
      rideSpeed = Math.abs(d.ride.speed);
    }
    let flags = 0;
    if (taxiRide) flags |= F.taxiRide;
    if (p.grounded) flags |= F.grounded;
    // a jump being charged on skis is a tuck to everyone else too
    if (p.tuck || (p.mode === "ski" && p.jumpCharge)) flags |= F.tuck;
    if (p.plough) flags |= F.plough;
    if (s.stats.hasSkis && !(p.mode === "walk" && skisAway(s))) {
      flags |= F.hasSkis; // (skistash) put away: on foot others see no skis on the shoulder (on skis / lifts as before)
      if (s.drive?.skis?.kind === "board") flags |= F.board;
    }
    if (s.carry?.hand) flags |= F.cup; // carried drink (sim/carry.ts), shown outdoors too
    if (p.mode === "lift" && p.liftId) {
      const lt = this.liftTypes.get(p.liftId) ?? "chair_lift";
      if (lt === "chair_lift" || lt === "gondola" || lt === "other") flags |= F.seated;
      if (lt === "gondola") flags |= F.gondola;
    }
    if (p.mode === "crashed" && (p.fall ? p.fall.phase === 2 : p.crashT < 0.9)) flags |= F.gettingUp;
    // falls (sim/fall.ts): while down, tuck = lying face down, plough = caught on hands and knees (remotes pose the same fall)
    if (p.mode === "crashed" && p.fall && !p.fall.back) flags |= F.tuck;
    if (p.mode === "ski" && p.butt) flags |= F.seated; // butt-sliding (seated while skiing)
    if (p.mode === "walk" && p.bench) {
      flags |= F.seated; // (sit) on a bench / chair outdoors (bit 16 is free on foot; old clients ignore it)
      if (isHotTubSeat(p.bench.key)) flags |= F.bathing;
    }
    if (p.mode === "ski" && !s.interior && p.pole !== undefined && p.grounded && !p.butt) flags |= F.pole; // double-poling (remotes animate the stroke)
    const b = s.brawl;
    if (b && (!s.interior || p.mode === "inside")) {
      // (barfight) swing / down bits indoors too (bits 13-15 don't clash with the indoor ones)
      if (b.swing) flags |= [F.swingA, F.swingB, F.swingA | F.swingB][SWING_KINDS.indexOf(b.swing.kind)] ?? 0;
      // (fight2) the detailed move / stance code (src/combat/moves.ts moveBits: free bits, old clients ignore them)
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
      // inside: interior-local position (same layout for everyone), seat + activity flags
      x = it.x;
      y = it.y;
      z = it.z;
      yaw = it.yaw;
      mode = MODES.indexOf("inside");
      if (it.seat >= 0) flags |= F.seated;
      if (s.brawl?.eject) flags |= F.carried; // (mpsync) others draw us over a bouncer's shoulder
      flags |= this.interiorFlags?.() ?? 0;
    }
    flags |= this.emoteBits?.() ?? 0;
    if (veh && !interior) flags |= this.crashBits?.() ?? 0; // (crash) dents / rollover of our car
    flags |= this.weaponBits?.() ?? 0; // held weapon, indoors too (src/interiors draws it in the hand)
    flags |= this.lampBits?.() ?? 0; // (loot) headlamp on
    if (!(this.serverFx & FX_LOOT)) flags &= ~(LOOT_EXT_MASK | LAMP_BIT); // (loot) an older server would clamp them into garbage
    // (xc) on XC skis: technique / stroke pace / sink in vcol (protocol.ts xcToWire; free in ski mode)
    if (XC_ENABLED && p.mode === "ski" && !veh && !interior && s.stats.xcSkis && s.stats.hasSkis && !p.butt && s.xc)
      vcol = xcToWire(s.xc.tech, s.stats.xcSkis === "skate", s.xc.period, s.xc.sink);
    if (p.mode === "walk" && !veh && !interior) vcol = this.mountBits?.() || vcol; // (ride) on a reindeer (free in walk mode)
    if (CLIMB_ENABLED && (p.mode === "walk" || p.mode === "crashed") && !veh && !interior && !vcol) vcol = climbToWire(p); // (climb) climbing / up on a top (src/player/climbPose.ts CLIMB_TAG) (climb3) or knocked down up there
    if ((p.mode === "walk" || (p.mode === "ski" && p.butt)) && !veh && !interior) vcol = this.sledBits?.() || vcol; // (sled) toboggan / snow tube
    if ((p.mode === "walk" || p.mode === "ski") && !veh && !interior && !vcol) vcol = this.joinBits?.() || 0; // (join) only into an empty vcol: never over XC / reindeer / climb / sled codes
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
    if (this.started && this.client.isOnline && !this.holdSend) {
      // (spawnsel) holdSend
      this.sendT += dt * 1000;
      if (this.sendT >= SEND_MS) {
        this.sendT = Math.min(this.sendT - SEND_MS, SEND_MS); // (mpsync) steady 10 Hz cadence (was reset to 0: ~6-7 frame drift)
        const w = this.localWire(s);
        const key = JSON.stringify(w);
        if (key !== this.lastSent || now - this.lastSentAt > KEEPALIVE_MS) {
          this.client.send(["s", ...w]);
          this.lastSent = key;
          this.lastSentAt = now;
        }
      }
    }
    const localHidden = s.player.mode === "inside" || !!s.interior;
    this.remotes.update(dt, time, camera, hourOfDay(s), localHidden);
    this.flushRemoteChat();
    this.afterRemotes?.(); // (passfix)
    this.watchPassengers(s);

    this.hudT += dt;
    if (this.hudT > 0.25) {
      this.hudT = 0;
      const st = this.client.status;
      const text =
        st === "online"
          ? `🟢 ${this.playerCount} online` // (minhud) no room name / ping on the HUD (the room is in the chat join line)
          : st === "connecting"
            ? "🟡 Connecting…"
            : "⚪ Offline mode";
      this.chat.setStatus(text, this.started && st === "online" && this.playerCount > 1); // clean HUD: no "offline" / "connecting" pill; (minhud) nothing when you are alone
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

  /** Paint the local avatar in the chosen outfit (Avatar keeps its Look in a private field). */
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
