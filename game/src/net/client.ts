import { socketAddress } from "./serverAddress";
import { cleanRoom, DEFAULT_ROOM, FX_PAIR, PAIR, PROTO, validParked, type Welcome, type WireLook, type WireParked } from "./protocol";
import { validInvite, type WireInvite } from "./protocol";
import { validLook } from "./protocol";
import { validThrown } from "./protocol";
import { FX_LOOT, weaponFull } from "./protocol";
import { FX_DROPS, FX_ROBBERY } from "./protocol";
import { HELLO_WATCH, validCamId } from "./protocol";
import { FX_AUDIENCE, FX_BEARS, FX_EMOTE_EXT, FX_CROWD, FX_GROUPCALL, FX_NPCS, FX_SKIERS, FX_ANIMALS, FX_HUNTERS, FX_TALK } from "./protocol";
import { LOW_END, PHONE, TOUCH } from "../ui/device";
import { BUILD } from "../telemetry/build";
import { statsOptOut } from "../telemetry/optout";
import { CLOSE_RECONNECTING, RESUME_GRACE_MS } from "./resume";

export type NetStatus = "idle" | "connecting" | "online" | "offline";

export interface NetHandlers {
  welcome(w: Welcome): void;
  join(id: number, nick: string, look: WireLook): void;
  leave(id: number): void;
  states(serverMs: number, list: unknown[][]): void;
  chat(id: number, nick: string, text: string, ts?: number): void;
  rename(id: number, nick: string): void;
  look?(id: number, look: WireLook): void;
  notice(code: string, text: string): void;
  hit(attacker: number, target: number, kind: number, ax: number, az: number, kmh?: number): void;
  ping?(id: number, nick: string, x: number, z: number, label: string): void;
  quest?(id: number, nick: string, op: string, qid: string, data: unknown[]): void;
  robbed?(robber: number, nick: string): void;
  loot?(victim: number, nick: string, amount: number): void;
  shot?(id: number, weapon: number, ax: number, az: number, yaw: number, pitch: number): void;
  thrown?(id: number, item: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void;
  parked?(id: number, p: WireParked): void;
  invite?(id: number, nick: string, inv: WireInvite): void;
  inviteAnswer?(id: number, nick: string, ok: boolean): void;
  inviteWithdrawn?(id: number, act: string): void;
  status(s: NetStatus, why: string): void;
  feed?(m: unknown[]): void;
  viewers?(counts: Record<string, number>): void;
  watchers?(count: number): void;
  /** The server answered just now, and the device neither slept nor had its clock changed while it did. */
  awake?(): void;
}

export const voiceHook: { on: ((m: unknown[]) => void) | null } = { on: null };

export const npcHook: { on: ((m: unknown[]) => void) | null } = { on: null };
export const dropsHook: { on: ((m: unknown[]) => void) | null; welcome: ((w: Welcome) => void) | null } = { on: null, welcome: null };

const FX =
  FX_LOOT | FX_ROBBERY | FX_DROPS | FX_GROUPCALL | FX_EMOTE_EXT | FX_NPCS | FX_CROWD | FX_BEARS | FX_SKIERS | FX_ANIMALS | FX_HUNTERS | FX_TALK | FX_AUDIENCE;

const BACKOFF = [1, 3, 6, 12, 25, 45, 60, 60, 60, 60, 60, 120, 180];
// longer than it takes to notice a server that went silent after its welcome
const STEADY_MS = 30_000;
// a weak connection that keeps dropping still comes back at once, within the room's grace
const FREE_BOUNCES = 4;
const PONG_TIMEOUT_MS = 13_000;
const PROMPT_PONG_MS = 10_000;
/** how far the device clock and performance.now() may drift apart while the page is awake */
export const CLOCKS_AGREE_MS = 1000;
const ANSWER_TIMEOUT_MS = 13_000;
const STATE_SOON_MS = 150;
const LATE_TICK_MS = 8_000;
const WAKE_QUIET_MS = 5_000;
const WAKE_PROBE_MS = 4_000;
const TAB_KEY = "levisim.net.tab";
function tabToken(fresh = false): string {
  let t = "";
  try {
    t = (!fresh && sessionStorage.getItem(TAB_KEY)) || "";
  } catch {}
  if (!/^[a-z0-9]{8,32}$/.test(t)) t = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");
  try {
    sessionStorage.setItem(TAB_KEY, t);
  } catch {}
  return t;
}
let SESSION = tabToken();

function helloInfo(): [number, number, number, string] | [number, number, number, string, 1] {
  let gfx = -1;
  try {
    const set = localStorage.getItem("levisim.gfx"),
      auto = localStorage.getItem("levisim.gfx.auto");
    const t = set === "low" || set === "medium" || set === "high" ? set : LOW_END ? "low" : auto;
    gfx = t === "low" ? 0 : t === "medium" ? 1 : t === "high" ? 2 : -1;
  } catch {}
  return statsOptOut() ? [TOUCH ? 1 : 0, PHONE ? 1 : 0, gfx, BUILD, 1] : [TOUCH ? 1 : 0, PHONE ? 1 : 0, gfx, BUILD];
}

function serverUrl(room: string): string {
  const base = socketAddress();
  return `${base}${base.includes("?") ? "&" : "?"}room=${encodeURIComponent(room)}`;
}

// under the room's grace: a hello takes a while to arrive, and keeping a build is the safer mistake
const LATE_HELLO_MS = RESUME_GRACE_MS - 5000;

export class NetClient {
  status: NetStatus = "idle";
  watch = false;
  room = DEFAULT_ROOM;
  ping = -1;
  private ws: WebSocket | null = null;
  private hops = 0;
  private fails = 0;
  /** connections in a row that the server ended soon after its welcome */
  private bounces = 0;
  private welcomedAt = 0;
  /** goes up with every welcome, so that a break too short to be seen is noticed */
  links = 0;
  private wanted = DEFAULT_ROOM;
  private retryTimer = 0;
  private pingTimer = 0;
  /** pings not answered yet, oldest first: when each went out, on performance.now() and on the device's clock */
  private pings: [number, number][] = [];
  private lastRx = 0;
  private heardAt = 0;
  private lateHellos = 0;
  private pingOut = 0;
  /** when the oldest message the room must answer went out, 0 when nothing is owed; pongs do not count, because they come without the room running */
  private askedAt = 0;
  private pairs = false;
  /** my state, until the end of this frame's work: the NPC poses of the same frame go along with it */
  private held: unknown[] | null = null;
  private statedAt = -Infinity;
  private openTimer = 0;
  private stopped = true;
  private fatal = false;
  private probeTimer = 0;

  constructor(
    private h: NetHandlers,
    private hello: () => [string, WireLook],
  ) {
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", (e) => {
        if (!e.persisted) this.drop();
      });
      // or a pending retry would otherwise only be noticed seconds to a minute later
      const wake = () => this.wake();
      window.addEventListener("pageshow", wake);
      window.addEventListener("online", wake);
      document.addEventListener("visibilitychange", wake);
    }
  }

  private wake(): void {
    if (this.stopped || this.fatal || document.visibilityState === "hidden") return;
    if (this.status === "offline") return this.open();
    const ws = this.ws;
    if (this.status !== "online" || !ws || ws.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now - this.lastRx < WAKE_QUIET_MS) return;
    clearTimeout(this.probeTimer);
    this.pingOut = now;
    try {
      this.sendPing(ws);
    } catch {
      return this.failed("send failed");
    }
    this.probeTimer = window.setTimeout(() => {
      if (this.ws === ws && this.lastRx < now) this.failed("no reply after wake");
    }, WAKE_PROBE_MS);
  }

  start(room = DEFAULT_ROOM): void {
    this.stopped = false;
    this.fatal = false;
    this.room = this.wanted = cleanRoom(room) || DEFAULT_ROOM;
    this.fails = this.bounces = 0;
    this.hops = 0;
    this.open();
  }

  get outdated(): boolean {
    return this.fatal;
  }

  get trying(): boolean {
    return !this.stopped && !this.fatal && !this.isOnline;
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.drop();
    this.forgetSlot();
    this.setStatus("offline", "stopped");
  }

  switchRoom(room: string): void {
    this.room = this.wanted = room;
    this.fails = this.bounces = 0;
    this.hops = 0;
    this.drop();
    this.forgetSlot();
    this.open();
  }

  /** brings the room's copy of my state up to date before a message it checks against that state; villagers ("l") have a wide range and come too often */
  beforeSend: (() => void) | null = null;

  private asked(): void {
    if (!this.askedAt) this.askedAt = performance.now();
  }

  get isOnline(): boolean {
    return this.status === "online";
  }

  send(m: unknown[]): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN || this.status !== "online") return false;
    if (m[0] === "s") this.asked(), (this.statedAt = performance.now());
    else if (m[0] !== "l") this.beforeSend?.();
    if (this.pairs && m[0] === "s") {
      this.release();
      this.held = m;
      queueMicrotask(this.release);
      return true;
    }
    if (this.held && m[0] === "l") {
      this.ws.send(JSON.stringify([PAIR, this.held, m]));
      this.held = null;
      return true;
    }
    this.release();
    this.ws.send(JSON.stringify(m));
    return true;
  }

  get holdsState(): boolean {
    return this.held !== null;
  }

  /** a state that can take NPC poses along went out moments ago, so the next one is near */
  get stateSoon(): boolean {
    return this.pairs && performance.now() - this.statedAt < STATE_SOON_MS;
  }

  private readonly release = (): void => {
    const m = this.held;
    this.held = null;
    if (m && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  };

  // the room has no slot of ours to resume any more, so every hello from here is a late one
  private forgetSlot(): void {
    if (this.heardAt) this.heardAt = -Infinity;
  }

  private setStatus(s: NetStatus, why: string): void {
    if (this.status === s) return;
    this.status = s;
    this.h.status(s, why);
  }

  private drop(code = 1000): void {
    clearInterval(this.pingTimer);
    clearTimeout(this.openTimer);
    clearTimeout(this.probeTimer);
    this.release();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null;
      try {
        ws.close(code);
      } catch {}
    }
  }

  private open(): void {
    clearTimeout(this.retryTimer);
    this.drop(CLOSE_RECONNECTING);
    if (this.stopped) return;
    this.setStatus("connecting", "");
    let ws: WebSocket;
    try {
      ws = new WebSocket(serverUrl(this.room));
    } catch {
      return this.failed("bad url");
    }
    this.ws = ws;
    this.openTimer = window.setTimeout(() => {
      if (this.ws === ws && ws.readyState !== WebSocket.OPEN) this.failed("timeout");
    }, 6000);
    ws.onopen = () => {
      clearTimeout(this.openTimer);
      const [nick, look] = this.hello();
      ws.send(JSON.stringify(this.watch ? ["h", PROTO, nick, look, null, helloInfo(), FX, HELLO_WATCH] : ["h", PROTO, nick, look, SESSION, helloInfo(), FX]));
      this.askedAt = 0;
      this.asked();
      this.lastRx = performance.now();
      if (this.heardAt && Date.now() - this.heardAt > LATE_HELLO_MS) this.lateHellos++;
      this.pingOut = 0;
      this.pings = [];
      let tickAt = performance.now();
      this.pingTimer = window.setInterval(() => {
        const now = performance.now();
        // the page slept: answers that came meanwhile are read only after this
        if (this.askedAt && now - tickAt > LATE_TICK_MS) this.askedAt = now;
        tickAt = now;
        if (this.ws === ws && this.pingOut && this.pingOut > this.lastRx && now - this.pingOut > PONG_TIMEOUT_MS) return this.failed("no reply");
        if (this.ws === ws && this.askedAt && now - this.askedAt > ANSWER_TIMEOUT_MS) return this.failed("no answer");
        if (ws.readyState === WebSocket.OPEN) {
          if (!this.pingOut || this.pingOut < this.lastRx) this.pingOut = now;
          this.sendPing(ws);
        }
      }, 4000);
    };
    ws.onmessage = (ev) => this.message(String(ev.data));
    ws.onerror = () => {};
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      clearInterval(this.pingTimer);
      if (ev.code === 4001) return;
      if (ev.code === 4003) (SESSION = tabToken(true)), this.forgetSlot();
      this.failed(ev.reason || `closed ${ev.code}`);
    };
  }

  private failed(why: string): void {
    this.drop(CLOSE_RECONNECTING);
    if (this.status === "online") {
      this.bounces = performance.now() - this.welcomedAt < STEADY_MS ? this.bounces + 1 : 0;
      this.fails = Math.max(0, this.bounces - FREE_BOUNCES);
    }
    this.setStatus("offline", this.fatal ? "version" : why);
    if (this.stopped || this.fatal) return;
    const s = BACKOFF[Math.min(this.fails, BACKOFF.length - 1)];
    this.fails++;
    // spread out, or everyone the server lost would come back in the same instant
    this.retryTimer = window.setTimeout(() => this.open(), s * (700 + 300 * Math.random()));
  }

  private sendPing(ws: WebSocket): void {
    this.pings.push([performance.now(), Date.now()]);
    ws.send("ping");
  }

  private message(data: string): void {
    this.lastRx = performance.now();
    if (this.status === "online") this.heardAt = Date.now();
    if (data === "pong") {
      const [sent, sentAt] = this.pings.shift() ?? [performance.now(), Number.NaN];
      const rtt = performance.now() - sent;
      this.ping = this.ping < 0 ? rtt : this.ping * 0.7 + rtt * 0.3;
      // performance.now() runs on through a sleep on some devices, so a long round trip may hold one
      if (rtt < PROMPT_PONG_MS && Math.abs(Date.now() - sentAt - rtt) < CLOCKS_AGREE_MS) this.h.awake?.();
      return;
    }
    this.askedAt = 0;
    let m: unknown;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (!Array.isArray(m)) return;
    const h = this.h;
    switch (m[0]) {
      case "w": {
        const w = m[1] as Welcome;
        this.room = w.room;
        this.pairs = !!((w.fx ?? 0) & FX_PAIR);
        this.hops = 0;
        this.welcomedAt = performance.now();
        this.links++;
        // after two late hellos, a resume is of the slot made by the first one, whose welcome never arrived
        if (this.lateHellos > 1) delete w.re;
        this.lateHellos = 0;
        // the wall clock: performance.now() stands still while a phone sleeps
        this.heardAt = Date.now();
        this.setStatus("online", "");
        h.welcome(w);
        dropsHook.welcome?.(w);
        if (this.ws) this.sendPing(this.ws);
        break;
      }
      case "f": {
        const next = cleanRoom(m[1]);
        if (!next || ++this.hops > 20) {
          this.hops = 0;
          this.room = this.wanted;
          return this.failed("all rooms full");
        }
        h.notice("full", `Room ${this.room} is full, heading over to ${next}.`);
        this.room = next;
        this.open();
        break;
      }
      case "j":
        h.join(m[1] as number, String(m[2]), m[3] as WireLook);
        break;
      case "l":
        h.leave(m[1] as number);
        break;
      case "S":
        h.states(m[1] as number, m[2] as unknown[][]);
        break;
      case "c":
        h.chat(m[1] as number, String(m[2]), String(m[3]), typeof m[4] === "number" ? m[4] : undefined);
        break;
      case "n":
        h.rename(m[1] as number, String(m[2]));
        break;
      case "O": {
        const l = validLook(m[2]);
        if (typeof m[1] === "number" && l) h.look?.(m[1], l);
        break;
      }
      case "X":
        if (typeof m[1] === "number" && typeof m[2] === "number" && typeof m[3] === "number")
          h.hit(m[1], m[2], m[3], Number(m[4]) / 100, Number(m[5]) / 100, typeof m[6] === "number" ? weaponFull(m[6], m[7]) : 0);
        break;
      case "Q":
        if (typeof m[1] === "number" && typeof m[3] === "string" && typeof m[4] === "string" && Array.isArray(m[5]))
          h.quest?.(m[1], String(m[2]), m[3], m[4], m[5]);
        break;
      case "K": {
        const pk = typeof m[1] === "number" ? validParked(m, 2) : null;
        if (pk) h.parked?.(m[1] as number, pk);
        break;
      }
      case "T": {
        const tv = typeof m[1] === "number" ? validThrown(m, 2) : null;
        if (tv) h.thrown?.(m[1] as number, tv[0], tv[1] / 100, tv[2] / 100, tv[3] / 100, tv[4] / 100, tv[5] / 100, tv[6] / 100);
        break;
      }
      case "B":
        if (
          typeof m[1] === "number" &&
          typeof m[2] === "number" &&
          typeof m[3] === "number" &&
          typeof m[4] === "number" &&
          typeof m[5] === "number" &&
          typeof m[6] === "number"
        )
          h.shot?.(m[1], m[2], m[3] / 100, m[4] / 100, m[5] / 1000, m[6] / 1000);
        break;
      case "R":
        if (typeof m[1] === "number") h.robbed?.(m[1], String(m[2] ?? "Someone"));
        break;
      case "G":
        if (typeof m[1] === "number" && typeof m[3] === "number") h.loot?.(m[1], String(m[2] ?? "Someone"), m[3]);
        break;
      case "P":
        if (typeof m[1] === "number" && typeof m[3] === "number" && typeof m[4] === "number")
          h.ping?.(m[1], String(m[2]), m[3] / 100, m[4] / 100, String(m[5] ?? "here").slice(0, 40));
        break;
      case "V": {
        const inv = typeof m[1] === "number" ? validInvite([0, ...m.slice(3)], 0) : null;
        if (inv) h.invite?.(m[1] as number, String(m[2] ?? "Someone"), inv);
        break;
      }
      case "U":
        if (typeof m[1] === "number" && typeof m[2] === "string") h.inviteWithdrawn?.(m[1], m[2]);
        break;
      case "Y":
        if (typeof m[1] === "number") h.inviteAnswer?.(m[1], String(m[2] ?? "Someone"), m[3] === 1);
        break;
      case "F":
        h.feed?.(m.slice(1));
        break;
      case "W": {
        const v = m[1];
        if (!v || typeof v !== "object" || Array.isArray(v)) break;
        const counts: Record<string, number> = {};
        for (const [k, n] of Object.entries(v)) if (validCamId(k) && typeof n === "number" && n > 0) counts[k] = Math.min(9999, Math.floor(n));
        h.viewers?.(counts);
        break;
      }
      case "E":
        if (typeof m[1] === "number") h.watchers?.(m[1]);
        break;
      case "A":
      case "I":
      case "D":
      case "Z":
        voiceHook.on?.(m);
        break;
      case "M":
        dropsHook.on?.(m);
        break;
      case "L":
        npcHook.on?.(m);
        break;
      case "e":
        if (m[1] === "version") this.fatal = true;
        h.notice(String(m[1]), String(m[2]));
        break;
    }
  }
}
