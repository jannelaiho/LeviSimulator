/**
 * (voice) Proximity voice chat, server side: a validated signalling relay + short-lived TURN credentials + a hard
 * zero-cost guard. The server never sees audio (media is DTLS-SRTP through Cloudflare's TURN relays, end to end),
 * nothing here is logged or stored except the byte budget ledger.
 *
 * Secrets (wrangler secret put …; none of them is ever sent to a client or kept in the repo):
 *   TURN_KEY_ID, TURN_KEY_API_TOKEN   Cloudflare Realtime TURN key (dashboard: Realtime → TURN Server → Create).
 *                                     Missing = voice answers "unavailable", the game is otherwise unaffected.
 *   CF_ACCOUNT_ID, CF_ANALYTICS_TOKEN optional: real TURN egress (GraphQL callsTurnUsageAdaptiveGroups, token with
 *                                     "Account Analytics" read) feeds the guard as well as our own estimate.
 * Vars (optional): VOICE_MONTH_GB (default 700, rolling 30 days), VOICE_DAY_GB (default 25).
 * Dev only: VOICE_DEV_TURN = "turn:127.0.0.1:3478|user|pass" hands out that static TURN server instead (local tests).
 *
 * Guard: every credential reserves its worst-case egress (proto.ts voiceReserveBytes) in a ledger kept by one
 * dedicated Room instance (name "~voice-budget", which cleanRoom() can never produce, so no player can join it).
 * When a cap would be crossed, no new credentials are minted ("resting") and existing ones expire within the TTL.
 */
import {
  activeCall, // (call)
  callLinked,
  callOp,
  validCall,
  type CallSide,
  type CallSlot,
  cleanIceServers,
  filterSdp,
  reserveBudget,
  budgetSource, // (voice3)
  validSignal,
  VOICE_CRED_MIN_MS,
  VOICE_DAY_GB,
  VOICE_MONTH_GB,
  VOICE_PAIR_KEEP_MS,
  voiceReserveBytes,
  VOICE_SERVER_RANGE_CM,
  VOICE_TTL_S,
  type BudgetState,
} from "../src/voice/proto";
import type { WireState } from "../src/net/protocol";
import { VOICE_ENABLED } from "../src/flags";

/**
 * The one switch for the whole feature, client AND server: src/flags.ts VOICE_ENABLED. false = the room ignores
 * "a" / "i" / "d" (no relay, no credentials minted, the budget ledger untouched), whatever secrets are set.
 */
export const VOICE_SERVER_ON: boolean = VOICE_ENABLED;

export interface VoiceEnv {
  ROOMS: DurableObjectNamespace;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_TOKEN?: string;
  VOICE_MONTH_GB?: string;
  VOICE_DAY_GB?: string;
  VOICE_DEV_TURN?: string;
}

/** per-connection runtime voice state (in memory; the on/off flag itself lives in the attachment as `v`) */
export interface VoiceConn extends CallSlot {
  // (call) CallSlot: the player's phone call state
  /** approved pairs: peer id -> last valid offer / answer (ms) */
  pairs: Map<number, number>;
  sigTok: number;
  sigT: number;
  onT: number;
  credT: number;
  /** TURN username of the last credential (revoked when voice goes off / the player leaves) */
  turnUser?: string;
}

/** What the room hands us (structural: room.ts's Conn / Attachment fit). */
export interface VConn {
  a: { id: number; s: WireState | null; v?: 1 /** (voice2) has a microphone open */; vt?: 1 /** (call) */; nick?: string };
  voice?: VoiceConn;
}

export interface VoiceRoom {
  conns: Map<WebSocket, VConn>;
  env: VoiceEnv;
  send(ws: WebSocket, m: unknown): void;
  /** persist the attachment (voice flag) */
  save(ws: WebSocket, c: VConn): void;
  strike(ws: WebSocket, c: VConn, n: number): void;
}

export const BUDGET_ROOM = "~voice-budget";
const SIG_RATE = 2; // signalling messages per second per sender, burst SIG_BURST
const SIG_BURST = 12;
const ON_MIN_MS = 1500;

/** Cloudflare API calls give up after this long (then: no credentials, "unavailable") */
const API_TIMEOUT_MS = 5000;
let fellBack = false; // (voice3) the analytics fallback warning was logged (reset once a fresh figure is back)
/** room-wide credential bucket: burst ROOM_MINT_BURST, then one per ROOM_MINT_EVERY_MS (keyed by the room's conns map).
 *  (voice2) sized for a full room (ROOM_CAP 40) all needing one at once; each player then needs one per ~17 min */
const ROOM_MINT_BURST = 40;
const ROOM_MINT_EVERY_MS = 2000;
/** (voice2) talker flag changes: at most one per this many ms per player (the client retries until echoed) */
const TALK_MIN_MS = 500;
const roomMints = new WeakMap<object, { tok: number; t: number }>();

const vc = (c: VConn): VoiceConn => (c.voice ??= { pairs: new Map(), sigTok: SIG_BURST, sigT: Date.now(), onT: 0, credT: 0 });

const side = (c: VConn): CallSide => ({ id: c.a.id, voice: !!c.a.v, s: vc(c) }); // (call)

/** Handles "a" / "i" / "d" / "z" (call). Returns true if the tag was a voice message. */
export function voiceMessage(R: VoiceRoom, ws: WebSocket, c: VConn, m: unknown[], now: number): boolean {
  if (!VOICE_SERVER_ON) return m[0] === "a" || m[0] === "i" || m[0] === "d" || m[0] === "z"; // switched off: swallow silently
  switch (m[0]) {
    case "z": {
      // (call) ring / cancel / accept / decline / hangup: proto.ts callOp is the state machine (same room = same DO)
      const v = vc(c);
      v.sigTok = Math.min(SIG_BURST, v.sigTok + ((now - v.sigT) / 1000) * SIG_RATE);
      v.sigT = now;
      if (v.sigTok < 1) return (R.strike(ws, c, 1), true);
      v.sigTok -= 1;
      const z = validCall(m, 1);
      if (!z) return (R.strike(ws, c, 2), true);
      let tw: WebSocket | null = null,
        t: VConn | null = null;
      for (const [w2, o] of R.conns) if (o.a.id === z.to && o.a.id) (tw = w2), (t = o);
      const r = callOp(z.op, side(c), t ? side(t) : null, now, z.reason);
      if (r.toA) R.send(ws, r.toA);
      if (r.toB && tw) R.send(tw, r.toB[1] === "ring" ? [...r.toB, c.a.nick ?? ""] : r.toB);
      return true;
    }
    case "a": {
      const v = vc(c);
      const on = m[1] === 1;
      if (m[1] !== 0 && m[1] !== 1) return (R.strike(ws, c, 1), true);
      // (voice2) ["a", 1, talker]: talker = 1 while the player has a microphone open (only pairs with a talker connect)
      const talk = on && m[2] === 1 ? 1 : 0;
      const was = !!c.a.v,
        wasT = c.a.vt ? 1 : 0;
      if (on && was && wasT !== talk) {
        // only the talker flag changed: tell everyone (and echo to the sender, which retries until it sees it)
        if (now - v.onT < TALK_MIN_MS) return true;
        v.onT = now;
        if (talk) c.a.vt = 1;
        else delete c.a.vt;
        R.save(ws, c);
        for (const [w2, o] of R.conns) if (o.a.id) R.send(w2, ["A", c.a.id, 1, talk]);
        return true;
      }
      if (on && now - v.onT < ON_MIN_MS) return true;
      v.onT = now;
      if (on) {
        // (again while on = a resync: the sender gets the current list, the others hear nothing new)
        if (!was) {
          c.a.v = 1;
          if (talk) c.a.vt = 1;
          R.save(ws, c);
        }
        for (const [w2, o] of R.conns) {
          if (!o.a.id) continue;
          if (o === c) {
            R.send(ws, ["A", c.a.id, 1, c.a.vt ? 1 : 0]); // (voice2) echo: the client knows what the server has
            continue;
          }
          if (o.a.v) R.send(ws, ["A", o.a.id, 1, o.a.vt ? 1 : 0]);
          if (!was) R.send(w2, ["A", c.a.id, 1, talk]);
        }
      } else if (c.a.v) {
        delete c.a.vt;
        voiceOff(R, ws, c, true);
      }
      return true;
    }
    case "i": {
      const v = vc(c);
      if (!c.a.v || !c.a.s) return (R.send(ws, ["I", 0, "off"]), true); // voice on and actually in the game
      if (now - v.credT < VOICE_CRED_MIN_MS) return (R.send(ws, ["I", 0, "rate"]), true);
      const rb = roomMints.get(R.conns) ?? { tok: ROOM_MINT_BURST, t: now };
      rb.tok = Math.min(ROOM_MINT_BURST, rb.tok + (now - rb.t) / ROOM_MINT_EVERY_MS);
      rb.t = now;
      roomMints.set(R.conns, rb);
      if (rb.tok < 1) return (R.send(ws, ["I", 0, "rate"]), true);
      rb.tok -= 1;
      v.credT = now;
      void mint(R.env, String(c.a.s?.[11] ?? "")).then((r) => {
        // (meetroom) the interior sizes the reservation
        if (!c.a.v) return; // turned off meanwhile
        if (r.ok) {
          v.turnUser = r.user;
          R.send(ws, ["I", 1, r.ice, VOICE_TTL_S]);
        } else R.send(ws, ["I", 0, r.why]);
      });
      return true;
    }
    case "d": {
      const v = vc(c);
      v.sigTok = Math.min(SIG_BURST, v.sigTok + ((now - v.sigT) / 1000) * SIG_RATE);
      v.sigT = now;
      if (v.sigTok < 1) return (R.strike(ws, c, 1), true);
      v.sigTok -= 1;
      const sg = validSignal(m, 1);
      if (!sg) return (R.strike(ws, c, 2), true);
      if (!c.a.v || sg.to === c.a.id) return true;
      let tw: WebSocket | null = null,
        t: VConn | null = null;
      for (const [w2, o] of R.conns) if (o.a.id === sg.to) (tw = w2), (t = o);
      if (!tw || !t || !t.a.v) return true; // a player with voice off is not connectable at all
      const approved = now - (v.pairs.get(sg.to) ?? -Infinity) < VOICE_PAIR_KEEP_MS;
      if (sg.kind === "b") {
        v.pairs.delete(sg.to);
        t.voice?.pairs.delete(c.a.id);
        if (approved) R.send(tw, ["D", c.a.id, "b", ""]);
        return true;
      }
      // (call) an accepted call between exactly these two may signal at any distance in the room
      const viaCall = m[4] === "c" && callLinked(side(c), side(t), now);
      const near = nearEnough(c.a.s, t.a.s);
      if (!(viaCall || near === true || (near === null && approved))) return true;
      if (sg.kind === "r") {
        if (approved) R.send(tw, ["D", c.a.id, "r", ""]);
        return true;
      }
      const f = filterSdp(sg.sdp); // second line of defence: relay candidates only, raddr / c= / o= scrubbed
      if (!f || f.relay === 0) return true;
      v.pairs.set(sg.to, now);
      vc(t).pairs.set(c.a.id, now);
      R.send(tw, ["D", c.a.id, sg.kind, f.sdp]);
      return true;
    }
  }
  return false;
}

/**
 * true = both outdoors (or in the same interior) and within range; false = too far / different interiors;
 * null = one indoors, one out (positions are in different frames: only an already approved pair may go on).
 */
export function nearEnough(a: WireState | null, b: WireState | null): boolean | null {
  if (!a || !b) return false;
  if (a[11] !== b[11]) return a[11] && b[11] ? false : null;
  return Math.hypot(a[0] - b[0], a[2] - b[2]) <= VOICE_SERVER_RANGE_CM;
}

/** Voice off (asked, or the socket left): forget pairs, tell the others, revoke the TURN credential. */
export function voiceOff(R: VoiceRoom, ws: WebSocket | null, c: VConn, announce: boolean): void {
  const v = c.voice;
  const was = !!c.a.v;
  if (was) {
    delete c.a.v;
    if (ws) R.save(ws, c);
  }
  if (v) {
    // (call) a call ends when either side leaves the room or turns voice off
    const call = activeCall(v, Date.now());
    if (call) {
      v.call = null;
      for (const [w2, o] of R.conns)
        if (o !== c && o.a.id === call.peer) {
          if (o.voice?.call?.peer === c.a.id) o.voice.call = null;
          R.send(w2, ["Z", "hangup", c.a.id]);
        }
    }
    for (const o of R.conns.values()) o.voice?.pairs.delete(c.a.id);
    v.pairs.clear();
    if (v.turnUser) void revoke(R.env, v.turnUser);
    v.turnUser = undefined;
  }
  if (was && announce) for (const [w2, o] of R.conns) if (o !== c && o.a.id) R.send(w2, ["A", c.a.id, 0]);
}

// ------------------------------------------------------------------ TURN credentials

type Mint = { ok: true; ice: unknown[]; user: string } | { ok: false; why: "unavailable" | "resting" };

async function mint(env: VoiceEnv, interior = ""): Promise<Mint> {
  if (!VOICE_SERVER_ON) return { ok: false, why: "unavailable" };
  if (env.VOICE_DEV_TURN) {
    const [url, username, credential] = env.VOICE_DEV_TURN.split("|");
    const ice = cleanIceServers([{ urls: [url], username, credential }]);
    return ice.length ? { ok: true, ice, user: "" } : { ok: false, why: "unavailable" };
  }
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return { ok: false, why: "unavailable" };
  // the guard first: reserve the worst case this credential could cost
  try {
    const stub = env.ROOMS.get(env.ROOMS.idFromName(BUDGET_ROOM));
    const r = await stub.fetch("https://voice/voice-budget", {
      method: "POST",
      body: JSON.stringify({ bytes: voiceReserveBytes(interior) }) /* (meetroom) more peers there */,
    });
    const j = r.ok ? ((await r.json()) as { ok?: boolean; why?: string }) : null;
    if (!j?.ok) return { ok: false, why: j?.why === "unavailable" ? "unavailable" : "resting" };
  } catch {
    return { ok: false, why: "resting" };
  }
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: VOICE_TTL_S }),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (!r.ok) {
      console.warn("[voice] TURN credentials request failed:", r.status); // status only, never a secret
      return { ok: false, why: "unavailable" };
    }
    const j = (await r.json()) as { iceServers?: unknown };
    const ice = cleanIceServers(j.iceServers);
    if (!ice.length) return { ok: false, why: "unavailable" };
    return { ok: true, ice, user: ice[0].username };
  } catch {
    console.warn("[voice] TURN credentials request failed: network / timeout");
    return { ok: false, why: "unavailable" };
  }
}

async function revoke(env: VoiceEnv, user: string): Promise<void> {
  if (!user || !env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return;
  try {
    await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/${encodeURIComponent(user)}/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}` },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    /* it expires on its own within the TTL */
  }
}

// ------------------------------------------------------------------ budget ledger (runs in the "~voice-budget" Room instance)

const REAL_EVERY_MS = 15 * 60_000;

/** POST /voice-budget {bytes}: reserve or refuse. Only reachable DO-to-DO (the worker only forwards /api/ws upgrades). */
export async function budgetFetch(storage: DurableObjectStorage, env: VoiceEnv, req: Request): Promise<Response> {
  if (!VOICE_SERVER_ON) return Response.json({ ok: false }, { status: 404 });
  let bytes = 0;
  try {
    bytes = Number(((await req.json()) as { bytes?: unknown }).bytes);
  } catch {
    /* bad body */
  }
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > 1e10) return Response.json({ ok: false }, { status: 400 });
  const now = Date.now();
  const analytics = !!(env.CF_ACCOUNT_ID && env.CF_ANALYTICS_TOKEN);
  // the (slow) analytics read happens BEFORE the read-modify-write below, which then has no await but storage
  // (the input gate keeps it atomic): two concurrent reservations can never overwrite each other
  let real: { month: number; day: number } | null = null;
  if (analytics && now - ((await storage.get<number>("voiceRealT")) ?? 0) > REAL_EVERY_MS) {
    await storage.put("voiceRealT", now);
    real = await realEgress(env, now);
  }
  return serial(storage, () => reserve(storage, env, bytes, now, analytics, real));
}

/** one ledger update at a time (the DO input gate already gives this; this makes it explicit and testable) */
const queues = new WeakMap<object, Promise<unknown>>();
function serial<T>(key: object, fn: () => Promise<T>): Promise<T> {
  const p = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  queues.set(
    key,
    p.catch(() => undefined),
  );
  return p;
}

async function reserve(
  storage: DurableObjectStorage,
  env: VoiceEnv,
  bytes: number,
  now: number,
  analytics: boolean,
  real: { month: number; day: number } | null,
): Promise<Response> {
  const st: BudgetState = (await storage.get<BudgetState>("voiceBudget")) ?? { days: {} };
  if (real !== null) (st.real = real.month), (st.realDay = real.day), (st.realT = now);
  // (voice3) usage figure missing or stale: voice keeps running on the estimate ledger (same caps); one warning per fallback
  const src = analytics ? budgetSource(st, now) : "estimate";
  if (analytics && src !== "real" && !fellBack) console.warn("[voice] usage figure unavailable: budget on the estimate");
  if (analytics) fellBack = src !== "real";
  const month = Number(env.VOICE_MONTH_GB) > 0 ? Number(env.VOICE_MONTH_GB) : VOICE_MONTH_GB;
  const day = Number(env.VOICE_DAY_GB) > 0 ? Number(env.VOICE_DAY_GB) : VOICE_DAY_GB;
  const ok = reserveBudget(st, now, bytes, Math.min(month, 950), Math.min(day, 950));
  await storage.put("voiceBudget", st);
  return Response.json({ ok });
}

/** Real TURN egress (bytes) over the last 30 days from Cloudflare's GraphQL analytics; null when unknown. */
async function realEgress(env: VoiceEnv, now: number): Promise<{ month: number; day: number } | null> {
  const acct = String(env.CF_ACCOUNT_ID).trim();
  if (!/^[0-9a-f]{32}$/i.test(acct)) return null;
  const d = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  // values inlined (account id checked above, dates generated here): no variable type names to get wrong
  // (voice2) two sums via GraphQL aliases: the last 30 days and today (UTC)
  const q = `{viewer{accounts(filter:{accountTag:"${acct}"}){m:callsTurnUsageAdaptiveGroups(limit:10000,filter:{date_geq:"${d(now - 29 * 86_400_000)}",date_leq:"${d(now)}"}){sum{egressBytes}} t:callsTurnUsageAdaptiveGroups(limit:10000,filter:{date_geq:"${d(now)}",date_leq:"${d(now)}"}){sum{egressBytes}}}}}`;
  try {
    const r = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: q }),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (!r.ok) {
      console.warn("[voice] analytics read failed:", r.status);
      return null;
    }
    type G = { sum?: { egressBytes?: number } }[];
    const j = (await r.json()) as { data?: { viewer?: { accounts?: { m?: G; t?: G }[] } } };
    const acc = j.data?.viewer?.accounts?.[0];
    if (!Array.isArray(acc?.m) || !Array.isArray(acc?.t)) {
      console.warn("[voice] analytics read failed: unexpected answer");
      return null;
    }
    const sum = (g: G) => g.reduce((a, x) => a + (Number(x.sum?.egressBytes) || 0), 0);
    return { month: sum(acc.m), day: sum(acc.t) };
  } catch {
    console.warn("[voice] analytics read failed: network / timeout");
    return null;
  }
}
