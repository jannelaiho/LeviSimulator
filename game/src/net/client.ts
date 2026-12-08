/** WebSocket connection to the Room Durable Object: connect, room hopping, reconnect, ping. */
import { cleanRoom, DEFAULT_ROOM, PROTO, validParked, type Welcome, type WireLook, type WireParked } from "./protocol";
import { validInvite, type WireInvite } from "./protocol"; // (social)
import { validLook } from "./protocol"; // (profiles)
import { validThrown } from "./protocol"; // (throw)
import { FX_LOOT, weaponFull } from "./protocol"; // (loot)
import { FX_DROPS, FX_ROBBERY } from "./protocol";
import { DROPS_ENABLED } from "../flags";
import { LOW_END, PHONE, TOUCH } from "../ui/device"; // (stats)

export type NetStatus = "idle" | "connecting" | "online" | "offline";

export interface NetHandlers {
  welcome(w: Welcome): void;
  join(id: number, nick: string, look: WireLook): void;
  leave(id: number): void;
  states(serverMs: number, list: unknown[][]): void;
  chat(id: number, nick: string, text: string, ts?: number): void; // (chatts) ts = server send time, may be missing from old servers
  rename(id: number, nick: string): void;
  /** (profiles) another player changed outfit */
  look?(id: number, look: WireLook): void;
  notice(code: string, text: string): void;
  /** a player hit another (ax/az: attacker position in metres) */
  hit(attacker: number, target: number, kind: number, ax: number, az: number, kmh?: number): void;
  /** a player dropped a "meet here" ping (x/z in metres) */
  ping?(id: number, nick: string, x: number, z: number, label: string): void;
  /** a relayed quest / co-op message (src/quests) */
  quest?(id: number, nick: string, op: string, qid: string, data: unknown[]): void;
  /** someone is going through our pockets while we're down (src/player/crime.ts answers with sendLoot) */
  robbed?(robber: number, nick: string): void;
  /** the player we robbed handed over `amount` euros */
  loot?(victim: number, nick: string, amount: number): void;
  /** (guns) another player fired a gun (ax/az metres, yaw/pitch radians) */
  shot?(id: number, weapon: number, ax: number, az: number, yaw: number, pitch: number): void;
  /** (throw) another player threw something: item code, launch point (m), velocity (m/s) */
  thrown?(id: number, item: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void;
  /** (netsync) another player's sim moved a parked car (validated payload) */
  parked?(id: number, p: WireParked): void;
  /** (social) another player invited us to an activity (x/z metres) */
  invite?(id: number, nick: string, inv: WireInvite): void;
  /** (social) the answer to one of our invites */
  inviteAnswer?(id: number, nick: string, ok: boolean): void;
  /** (social) player id withdrew their invite for act */
  inviteWithdrawn?(id: number, act: string): void;
  status(s: NetStatus, why: string): void;
  /** (feed) Frostagram push relayed by the room: ["p", id, nick] new post · ["l", postId, likerNick, likes] */
  feed?(m: unknown[]): void;
}

/** (voice) receiver for the voice messages "A" / "I" / "D", set by the lazy-loaded src/voice module */
export const voiceHook: { on: ((m: unknown[]) => void) | null } = { on: null };

/** receiver for dropped things ("M" and Welcome.drops), set by src/drops when DROPS_ENABLED */
export const dropsHook: { on: ((m: unknown[]) => void) | null; welcome: ((w: Welcome) => void) | null } = { on: null, welcome: null };

/** capability bits this client announces in its hello */
const FX = FX_LOOT | FX_ROBBERY | (DROPS_ENABLED ? FX_DROPS : 0);

const BACKOFF = [1, 3, 6, 12, 25, 45, 60]; // (mpsync) first retry quickly: a dropped socket is usually a blip
/** (mpsync) a ping unanswered for this long (with nothing else received) = the connection is dead even if the socket never closed (half-open TCP) */
const PONG_TIMEOUT_MS = 13_000;
/** (mpsync) per-page-session token sent in the hello: the room drops our own stale ghost (old socket not yet closed) on reconnect */
// (reloadclone) kept per browser tab in sessionStorage, so a page reload says hello with the same token and the room
// replaces the old page's player (whose close may never have reached it) instead of leaving a clone of us standing there.
// Never the nick: a different player with the same name has a different token. Other tabs have their own token.
const TAB_KEY = "levisim.net.tab"; // (reloadclone)
function tabToken(fresh = false): string {
  // (reloadclone)
  let t = "";
  try {
    t = (!fresh && sessionStorage.getItem(TAB_KEY)) || "";
  } catch {
    /* storage blocked: a token for this page only */
  }
  if (!/^[a-z0-9]{8,32}$/.test(t)) t = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");
  try {
    sessionStorage.setItem(TAB_KEY, t);
  } catch {
    /* storage blocked */
  }
  return t;
}
let SESSION = tabToken(); // (reloadclone) let: a duplicated tab (copied sessionStorage) mints a new one, see onclose 4003

/**
 * (stats) anonymous hello extra for the owner's aggregate stats (worker/stats.ts): [touch 0|1, phone 0|1, graphics
 * tier 0 low · 1 medium · 2 high · -1 unknown, build id = the content hash of this chunk's file name]. No ids.
 */
function helloInfo(): [number, number, number, string] {
  let gfx = -1;
  try {
    const set = localStorage.getItem("levisim.gfx"),
      auto = localStorage.getItem("levisim.gfx.auto"); // keys of src/render/quality.ts
    const t = set === "low" || set === "medium" || set === "high" ? set : LOW_END ? "low" : auto;
    gfx = t === "low" ? 0 : t === "medium" ? 1 : t === "high" ? 2 : -1;
  } catch {
    /* storage blocked */
  }
  const build = /\/assets\/[a-z]+-([\w-]{6,16})\.js$/i.exec(new URL(import.meta.url).pathname)?.[1] ?? "dev";
  return [TOUCH ? 1 : 0, PHONE ? 1 : 0, gfx, build];
}

function serverUrl(room: string): string {
  const q = new URLSearchParams(location.search).get("server");
  const env = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_NET_URL;
  const base = q || env || `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/ws`;
  return `${base}${base.includes("?") ? "&" : "?"}room=${encodeURIComponent(room)}`;
}

export class NetClient {
  status: NetStatus = "idle";
  room = DEFAULT_ROOM;
  /** round-trip time in ms (smoothed), -1 unknown */
  ping = -1;
  private ws: WebSocket | null = null;
  private hops = 0;
  private fails = 0;
  private retryTimer = 0;
  private pingTimer = 0;
  private pingSent = 0;
  /** (mpsync) last time anything arrived on the socket; oldest unanswered ping (0 = none) */
  private lastRx = 0;
  private pingOut = 0;
  private openTimer = 0;
  private stopped = true;
  private fatal = false;

  constructor(
    private h: NetHandlers,
    private hello: () => [string, WireLook],
  ) {
    // (reloadclone) best-effort bye: close our socket while the page goes away (reload / leave), so the room hears it
    if (typeof window !== "undefined")
      window.addEventListener("pagehide", (e) => {
        if (!e.persisted) this.drop();
      });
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

  /** Switch room (e.g. /room sirkka-2). */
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

  private drop(): void {
    clearInterval(this.pingTimer);
    clearTimeout(this.openTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null;
      try {
        ws.close(1000);
      } catch {
        /* ignore */
      }
    }
  }

  private open(): void {
    clearTimeout(this.retryTimer);
    this.drop();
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
      ws.send(JSON.stringify(["h", PROTO, nick, look, SESSION, helloInfo(), FX])); // (stats) helloInfo (loot) capability bits
      this.lastRx = performance.now();
      this.pingOut = 0;
      this.pingTimer = window.setInterval(() => {
        const now = performance.now();
        // (mpsync) dead-socket watchdog (timers may be throttled in hidden tabs: only an unanswered ping counts)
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
      if (ev.code === 4001) return; // room full: "f" already handled
      // (reloadclone) 4003 on our live socket = another tab said hello with our token (a duplicated tab copies
      // sessionStorage) and took this player over: carry on as a separate player with a token of our own
      if (ev.code === 4003) (SESSION = tabToken(true)), (this.fails = 0);
      this.failed(ev.reason || `closed ${ev.code}`);
    };
  }

  private failed(why: string): void {
    this.drop();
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
        h.chat(m[1] as number, String(m[2]), String(m[3]), typeof m[4] === "number" ? m[4] : undefined); // (chatts) old servers may omit ts
        break;
      case "n":
        h.rename(m[1] as number, String(m[2]));
        break;
      case "O": {
        // (profiles) outfit update
        const l = validLook(m[2]);
        if (typeof m[1] === "number" && l) h.look?.(m[1], l);
        break;
      }
      case "X":
        if (typeof m[1] === "number" && typeof m[2] === "number" && typeof m[3] === "number")
          h.hit(m[1], m[2], m[3], Number(m[4]) / 100, Number(m[5]) / 100, typeof m[6] === "number" ? weaponFull(m[6], m[7]) : 0); // (loot) a found weapon's own index when the 8th element agrees
        break;
      case "Q":
        if (typeof m[1] === "number" && typeof m[3] === "string" && typeof m[4] === "string" && Array.isArray(m[5]))
          h.quest?.(m[1], String(m[2]), m[3], m[4], m[5]);
        break;
      case "K": {
        // (netsync) parked car pose from another player
        const pk = typeof m[1] === "number" ? validParked(m, 2) : null;
        if (pk) h.parked?.(m[1] as number, pk);
        break;
      }
      case "T": {
        // (throw) someone threw what they carried
        const tv = typeof m[1] === "number" ? validThrown(m, 2) : null;
        if (tv) h.thrown?.(m[1] as number, tv[0], tv[1] / 100, tv[2] / 100, tv[3] / 100, tv[4] / 100, tv[5] / 100, tv[6] / 100);
        break;
      }
      case "B": // (guns) someone fired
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
        // (social) invite from another player
        const inv = typeof m[1] === "number" ? validInvite([0, ...m.slice(3)], 0) : null;
        if (inv) h.invite?.(m[1] as number, String(m[2] ?? "Someone"), inv);
        break;
      }
      case "U": // (social) an invite we hold was withdrawn
        if (typeof m[1] === "number" && typeof m[2] === "string") h.inviteWithdrawn?.(m[1], m[2]);
        break;
      case "Y": // (social) answer to our invite
        if (typeof m[1] === "number") h.inviteAnswer?.(m[1], String(m[2] ?? "Someone"), m[3] === 1);
        break;
      case "F": // (feed) Frostagram push
        h.feed?.(m.slice(1));
        break;
      case "A": // (voice) voice on / off · TURN credentials · signalling (src/voice)
      case "I":
      case "D":
      case "Z": // (call) phone calls (src/voice/calls.ts)
        voiceHook.on?.(m);
        break;
      case "M":
        dropsHook.on?.(m);
        break;
      case "e":
        if (m[1] === "version") this.fatal = true;
        h.notice(String(m[1]), String(m[2]));
        break;
    }
  }
}
