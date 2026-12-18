/** WebSocket connection to the Room Durable Object: connect, room hopping, reconnect, ping. */
import { cleanRoom, DEFAULT_ROOM, PROTO, validParked, type Welcome, type WireLook, type WireParked } from "./protocol";
import { validInvite, type WireInvite } from "./protocol";
import { validLook } from "./protocol";
import { validThrown } from "./protocol";
import { FX_LOOT, weaponFull } from "./protocol";
import { FX_DROPS, FX_ROBBERY } from "./protocol";
import { HELLO_WATCH, validCamId } from "./protocol";
import { FX_BEARS, FX_EMOTE_EXT, FX_CROWD, FX_GROUPCALL, FX_NPCS, FX_SKIERS, FX_ANIMALS } from "./protocol";
import { NPC_SHARE_ENABLED } from "../flags";
import { LOW_END, PHONE, TOUCH } from "../ui/device";
import { statsOptOut } from "../telemetry/optout";
import { CLOSE_RECONNECTING } from "./resume";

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
  /** a player hit another (ax/az: attacker position in metres) */
  hit(attacker: number, target: number, kind: number, ax: number, az: number, kmh?: number): void;
  /** a player dropped a "meet here" ping (x/z in metres) */
  ping?(id: number, nick: string, x: number, z: number, label: string): void;
  quest?(id: number, nick: string, op: string, qid: string, data: unknown[]): void;
  robbed?(robber: number, nick: string): void;
  loot?(victim: number, nick: string, amount: number): void;
  /** another player fired a gun (ax/az metres, yaw/pitch radians) */
  shot?(id: number, weapon: number, ax: number, az: number, yaw: number, pitch: number): void;
  thrown?(id: number, item: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void;
  parked?(id: number, p: WireParked): void;
  /** another player invited us to an activity (x/z metres) */
  invite?(id: number, nick: string, inv: WireInvite): void;
  inviteAnswer?(id: number, nick: string, ok: boolean): void;
  inviteWithdrawn?(id: number, act: string): void;
  status(s: NetStatus, why: string): void;
  feed?(m: unknown[]): void;
  /** (watchers) how many watchers each camera has */
  viewers?(counts: Record<string, number>): void;
}

export const voiceHook: { on: ((m: unknown[]) => void) | null } = { on: null };

/** (npcshare) other players' NPC poses ("L"), set by src/npcshare */
export const npcHook: { on: ((m: unknown[]) => void) | null } = { on: null };
export const dropsHook: { on: ((m: unknown[]) => void) | null; welcome: ((w: Welcome) => void) | null } = { on: null, welcome: null };

const FX = FX_LOOT | FX_ROBBERY | FX_DROPS | FX_GROUPCALL | FX_EMOTE_EXT | (NPC_SHARE_ENABLED ? FX_NPCS | FX_CROWD | FX_BEARS | FX_SKIERS | FX_ANIMALS : 0);

const BACKOFF = [1, 3, 6, 12, 25, 45, 60];
/** a ping unanswered for this long (with nothing else received) = the connection is dead even if the socket never closed (half-open TCP) */
const PONG_TIMEOUT_MS = 13_000;
/** back from a hidden tab or a network change with nothing heard for this long: ask the server right away */
const WAKE_QUIET_MS = 5_000;
/** and give up on the socket if that ping is not answered in this time */
const WAKE_PROBE_MS = 4_000;
// replaces the old page's player (whose close may never have reached it) instead of leaving a clone of us standing there.
// Never the nick: a different player with the same name has a different token. Other tabs have their own token.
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
  const build = /\/assets\/[a-z]+-([\w-]{6,16})\.js$/i.exec(new URL(import.meta.url).pathname)?.[1] ?? "dev";
  return statsOptOut() ? [TOUCH ? 1 : 0, PHONE ? 1 : 0, gfx, build, 1] : [TOUCH ? 1 : 0, PHONE ? 1 : 0, gfx, build];
}

function serverUrl(room: string): string {
  const q = new URLSearchParams(location.search).get("server");
  const env = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_NET_URL;
  const base = q || env || `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/ws`;
  return `${base}${base.includes("?") ? "&" : "?"}room=${encodeURIComponent(room)}`;
}

export class NetClient {
  status: NetStatus = "idle";
  /** the next hello only watches (src/webcams): the room shows us to nobody and we send nothing after it */
  watch = false;
  room = DEFAULT_ROOM;
  /** round-trip time in ms (smoothed), -1 unknown */
  ping = -1;
  private ws: WebSocket | null = null;
  private hops = 0;
  private fails = 0;
  private retryTimer = 0;
  private pingTimer = 0;
  private pingSent = 0;
  private lastRx = 0;
  private pingOut = 0;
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
      // a phone that slept, a tab that was hidden or a laptop back on Wi-Fi: timers were paused, so a dead socket
      // or a pending retry would otherwise only be noticed seconds to a minute later
      const wake = () => this.wake();
      window.addEventListener("pageshow", wake);
      window.addEventListener("online", wake);
      document.addEventListener("visibilitychange", wake);
    }
  }

  /** check the connection now: reconnect at once if it is down, and probe it if it has been quiet */
  private wake(): void {
    if (this.stopped || this.fatal || document.visibilityState === "hidden") return;
    if (this.status === "offline") return this.open();
    const ws = this.ws;
    if (this.status !== "online" || !ws || ws.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now - this.lastRx < WAKE_QUIET_MS) return;
    clearTimeout(this.probeTimer);
    this.pingSent = this.pingOut = now;
    try {
      ws.send("ping");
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
    this.room = cleanRoom(room) || DEFAULT_ROOM;
    this.hops = 0;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.drop();
    this.setStatus("offline", "stopped");
  }

  switchRoom(room: string): void {
    this.room = room;
    this.hops = 0;
    this.drop();
    this.open();
  }

  get isOnline(): boolean {
    return this.status === "online";
  }

  send(m: unknown[]): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN || this.status !== "online") return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }

  private setStatus(s: NetStatus, why: string): void {
    if (this.status === s) return;
    this.status = s;
    this.h.status(s, why);
  }

  /** close the socket; 1000 tells the room we left, CLOSE_RECONNECTING that we are coming back */
  private drop(code = 1000): void {
    clearInterval(this.pingTimer);
    clearTimeout(this.openTimer);
    clearTimeout(this.probeTimer);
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
      this.lastRx = performance.now();
      this.pingOut = 0;
      this.pingTimer = window.setInterval(() => {
        const now = performance.now();
        if (this.ws === ws && this.pingOut && this.pingOut > this.lastRx && now - this.pingOut > PONG_TIMEOUT_MS) return this.failed("no reply");
        if (ws.readyState === WebSocket.OPEN) {
          if (!this.pingOut || this.pingOut < this.lastRx) this.pingOut = now;
          this.pingSent = performance.now();
          ws.send("ping");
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
      if (ev.code === 4003) (SESSION = tabToken(true)), (this.fails = 0);
      // the room forgot us after a long silence (a hidden tab): we are back, so rejoin now
      if (ev.code === 4004) this.fails = 0;
      this.failed(ev.reason || `closed ${ev.code}`);
    };
  }

  private failed(why: string): void {
    this.drop(CLOSE_RECONNECTING);
    this.setStatus("offline", why);
    if (this.stopped || this.fatal) return;
    const s = BACKOFF[Math.min(this.fails, BACKOFF.length - 1)];
    this.fails++;
    this.retryTimer = window.setTimeout(() => this.open(), s * 1000);
  }

  private message(data: string): void {
    this.lastRx = performance.now();
    if (data === "pong") {
      const rtt = performance.now() - this.pingSent;
      this.ping = this.ping < 0 ? rtt : this.ping * 0.7 + rtt * 0.3;
      return;
    }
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
        this.fails = 0;
        this.setStatus("online", "");
        h.welcome(w);
        dropsHook.welcome?.(w);
        this.pingSent = performance.now();
        this.ws?.send("ping");
        break;
      }
      case "f": {
        const next = cleanRoom(m[1]);
        if (!next || ++this.hops > 20) return this.failed("all rooms full");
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
