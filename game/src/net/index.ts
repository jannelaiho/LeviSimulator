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
import * as THREE from "three";
import type { World } from "../types";
import { hourOfDay, type SimState, type Toast } from "../sim";
import type { DriveState } from "../sim/driveTypes";
import type { Controls } from "../player/controls";
import type { Look } from "../npc/rig";
import type { Bubbles } from "../npc/talk";
import { ChatUi } from "./chat";
import { NetClient, type NetStatus } from "./client";
import { loadIdentity, randomLook, randomNick, saveIdentity, toLook, type Identity } from "./identity";
import { cleanNick, cleanRoom, F, MODES, NICK_MAX, ROOM_CAP, VEHICLES, yawToWire, type WireLook, type WireState } from "./protocol";
import { RemotePlayers, sampleFrom } from "./remotes";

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
  avatar?: { root: THREE.Object3D };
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
  private started = false;
  private sendT = 0;
  private lastSent = "";
  private lastSentAt = 0;
  private liftTypes = new Map<string, string>();
  private everOnline = false;
  private offlineToasted = false;
  private hudT = 0;
  private bubblePos = new THREE.Vector3();
  /** Extra F.* bits while inside an interior (dance / sing / ...), provided by src/interiors. */
  interiorFlags?: () => number;
  /** Chat bubble override (interiors draw their own); return true when handled. */
  chatHook?: (id: number, nick: string, text: string, self: boolean) => boolean;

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
          this.remotes.clear();
          for (const p of w.players) {
            const r = this.remotes.add(p.id, p.nick, p.look);
            if (p.s) r.push(sampleFrom(0, p.s));
          }
          if (w.nick !== this.id.nick) {
            this.id.nick = w.nick;
            saveIdentity(this.id);
          }
          this.lastSent = "";
          if (!this.everOnline) for (const [nick, text] of w.chat) this.chat.line("chat", text, nick);
          this.everOnline = true;
          this.chat.line("sys", `Connected to ${w.room} as ${w.nick}. ${w.players.length ? `${w.players.length} other ${w.players.length === 1 ? "skier is" : "skiers are"} here.` : "Nobody else here yet."} Press T to chat.`);
        },
        join: (id, nick, look) => {
          this.remotes.add(id, nick, look);
          this.chat.line("sys", `${nick} arrived in Sirkka`);
        },
        leave: (id) => {
          const r = this.remotes.map.get(id);
          if (r) this.chat.line("sys", `${r.nick} flew home`);
          this.remotes.remove(id);
        },
        states: (ms, list) => this.remotes.ingest(ms, list, this.selfId),
        chat: (id, nick, text) => {
          const r = this.remotes.map.get(id);
          this.chat.line("chat", text, nick, r ? nickColor(r.look.jacket.getHex()) : id === this.selfId ? nickColor(this.id.look[0]) : undefined);
          if (this.chatHook?.(id, nick, text, id === this.selfId)) return;
          if (id === this.selfId && o.avatar) {
            const root = o.avatar.root;
            const pos = new THREE.Vector3();
            this.o.bubbles.say(text, pos.copy(root.position).setY(root.position.y + 2.1), {
              who: nick,
              seconds: 5,
              follow: () => (root.visible ? pos.copy(root.position).setY(root.position.y + 2.1) : null),
            });
          } else if (r?.visible) {
            const pos = r.head.clone().setY(r.head.y + 0.15);
            this.o.bubbles.say(text, pos, { who: nick, seconds: 5, follow: () => (r.visible ? pos.copy(r.head).setY(r.head.y + 0.15) : null) });
          }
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
        status: (s, why) => this.onStatus(s, why),
      },
      () => [this.id.nick, this.id.look],
    );
    this.applyLook();
    if (o.titleSlot) this.mountTitle(o.titleSlot);
    if (location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviNet = this;
  }

  /** Call once the player is in the game (after the intro). */
  start(): void {
    if (this.started) return;
    this.started = true;
    if (this.id.online) this.client.start(new URLSearchParams(location.search).get("room") ?? undefined);
    else this.chat.line("sys", "Single-player trip. (Turn on “Play online” on the title screen to meet other skiers.)");
  }

  get playerCount(): number {
    return this.client.isOnline ? this.remotes.map.size + 1 : 0;
  }

  /** Returns true if the key was consumed (chat opened). */
  onKey(code: string, e: KeyboardEvent, blocked: boolean): boolean {
    if (!this.started || this.chat.isOpen) return this.chat.isOpen;
    if (blocked) return false;
    const enter = code === "Enter" || code === "NumpadEnter";
    if (code === "KeyT" || enter || code === "Slash") {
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
        this.o.toast({ text: this.everOnline ? "Lost the connection to Sirkka. Reconnecting in the background…" : "Offline mode: the server is having a sauna break. Carry on solo, we'll keep trying.", kind: "info" });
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
        const names = [this.id.nick + " (you)", ...[...this.remotes.map.values()].map((r) => r.nick + (r.cur && (r.cur.mode === "inside" || r.cur.interior) ? " (inside)" : ""))];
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
        return this.chat.line("sys", this.client.isOnline ? `You're in room ${this.client.room} (${this.playerCount}/${ROOM_CAP}). /room <name> to switch.` : "Offline mode.");
      }
      case "help":
      case "?":
        return this.chat.line("sys", "/nick NewName · /who · /room [name] · T or Enter to chat, Esc to cancel");
      default:
        return this.chat.line("err", `Unknown command /${cmd}. Try /help`);
    }
  }

  /** Snapshot of the local player in wire format. */
  private localWire(s: SimState): WireState {
    const p = s.player;
    let x = p.x, y = p.y, z = p.z, yaw = p.yaw;
    let mode = MODES.indexOf(p.mode as (typeof MODES)[number]);
    if (mode < 0) mode = 0;
    let veh = 0, vcol = 0;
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
    let flags = 0;
    if (p.grounded) flags |= F.grounded;
    if (p.tuck) flags |= F.tuck;
    if (p.plough) flags |= F.plough;
    if (s.stats.hasSkis) flags |= F.hasSkis;
    if (p.mode === "lift" && p.liftId) {
      const lt = this.liftTypes.get(p.liftId) ?? "chair_lift";
      if (lt === "chair_lift" || lt === "gondola" || lt === "other") flags |= F.seated;
      if (lt === "gondola") flags |= F.gondola;
    }
    if (p.mode === "crashed" && p.crashT < 0.9) flags |= F.gettingUp;
    const interior = (s.interior?.id ?? "").slice(0, 40).replace(/[^\w:.\-]/g, "_");
    const it = s.interior;
    if (it && interior) {
      // inside: interior-local position (same layout for everyone), seat + activity flags
      x = it.x;
      y = it.y;
      z = it.z;
      yaw = it.yaw;
      mode = MODES.indexOf("inside");
      if (it.seat >= 0) flags |= F.seated;
      flags |= this.interiorFlags?.() ?? 0;
    }
    return [
      Math.round(x * 100), Math.round(y * 100), Math.round(z * 100), yawToWire(yaw), mode,
      Math.round(Math.min(300, Math.abs(veh ? (d?.vehicles.find((q) => q.id === d.current)?.speed ?? 0) : p.speed)) * 100),
      Math.round(Math.max(0, Math.min(100, s.stats.intox))), flags, Math.round(Math.max(-1, Math.min(1, p.steer)) * 100), veh, vcol, interior,
    ];
  }

  update(dt: number, s: SimState, camera: THREE.Camera, time: number): void {
    const now = performance.now();
    if (this.started && this.client.isOnline) {
      this.sendT += dt * 1000;
      if (this.sendT >= SEND_MS) {
        this.sendT = 0;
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

    this.hudT += dt;
    if (this.hudT > 0.25) {
      this.hudT = 0;
      const st = this.client.status;
      const text =
        st === "online"
          ? `🟢 ${this.playerCount} online · ${this.client.room}${this.client.ping >= 0 ? ` · ${Math.round(this.client.ping)} ms` : ""}`
          : st === "connecting"
            ? "🟡 Connecting…"
            : "⚪ Offline mode";
      this.chat.setStatus(text, this.started && (this.id.online || st !== "idle"));
    }
  }

  /** Paint the local avatar in the chosen outfit (Avatar keeps its Look in a private field). */
  private applyLook(): void {
    const av = this.o.avatar as unknown as { look?: Look } | undefined;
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
    const dice = btn("🎲", "Random name");
    const sw = document.createElement("span");
    sw.className = "sw";
    const outfit = btn("👕 Outfit", "Shuffle your outfit colours");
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
