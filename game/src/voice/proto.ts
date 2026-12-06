/**
 * (voice) Shared, DOM-free rules for proximity voice chat: used by the client (src/voice) AND the worker
 * (worker/voice.ts), and unit-tested in Node (tests/voice-unit.mjs).
 *
 * Privacy model: media only ever flows through TURN relays (RTCPeerConnection iceTransportPolicy "relay"), and
 * every SDP that crosses the wire passes filterSdp() on the sender, again on the server and again on the receiver:
 * only `typ relay` candidates survive, their related address (raddr = the sender's public IP!) is blanked, and the
 * c= / o= / a=rtcp lines carry no address. No trickle ICE: candidates only travel inside the (filtered) SDP.
 *
 * Wire (client -> server):
 *   ["a", on]                 voice on (1) / off (0). Off = the server drops every pair and refuses signalling.
 *   ["i"]                     ask for short-lived TURN credentials (voice must be on)
 *   ["d", to, kind, sdp]      signalling to player `to`: kind "o" offer, "a" answer, "b" bye, "r" please restart ICE
 * Server -> client:
 *   ["A", id, on]             player id turned voice on / off (sent to everyone; the joiner gets the current list)
 *   ["I", ok, iceServers|reason, ttlS]   credentials (ok = 1) or why not (ok = 0: "unavailable" | "resting" | "rate" | "off")
 *   ["D", from, kind, sdp]    relayed signalling (only between two voice-on players near each other)
 * Old clients ignore A / I / D; old servers strike a / i / d (harmless) and never answer "I": voice says unavailable.
 */

/** start a connection to a voice-on player closer than this (m) … */
export const VOICE_CONNECT_M = 35;
/** … and drop it once they are farther than this (hysteresis) */
export const VOICE_DROP_M = 50;
/** at most this many simultaneous voice connections (the nearest) */
export const VOICE_MAX_PEERS = 6;
/** server: signalling only between players this close (cm; drop range + lag slack) */
export const VOICE_SERVER_RANGE_CM = 6500;
/** server: an approved pair may keep signalling (ICE restart, bye) while one of them is indoors for this long */
export const VOICE_PAIR_KEEP_MS = 30 * 60_000;
/** longest SDP accepted (an audio-only, Opus-only offer with a few relay candidates is ~1.2–2 KB) */
export const VOICE_SDP_MAX = 4000;
/** longest raw "d" message the room accepts (the room's normal cap is MAX_MSG_BYTES = 1 KB) */
export const VOICE_MSG_MAX = 4200;
/** TURN credential lifetime (s); the client refreshes ~3 min early and restarts ICE */
export const VOICE_TTL_S = 20 * 60;
/** one credential request per this many ms per connection */
export const VOICE_CRED_MIN_MS = 20_000;
/** (voice3) share of a credential's lifetime its connections actually carry voice: push-to-talk ~15 % of the time,
 *  Opus DTX sends almost nothing in silence, and in the meeting room one person speaks at a time. The estimate
 *  ledger (used whenever Cloudflare's usage figure is missing or stale) counts this, not the all-talking worst case,
 *  which would end a 10-40 player day after 1.5-6 h. The caps still hold on the real figure whenever it is fresh. */
export const VOICE_DUTY = 0.15;
/** egress one credential is expected to cause in its lifetime, for the budget guard (bytes): TTL × peers × 2 billed
 *  legs (listener leg + relay-to-relay leg) × ~7 KB/s (Opus ~28 kbps + RTP/SRTP/UDP/TURN overhead) × VOICE_DUTY */
export const VOICE_RESERVE_BYTES = Math.round(VOICE_TTL_S * (VOICE_MAX_PEERS + 1) * 2 * 7000 * VOICE_DUTY); // (call) + 1: a call partner on top of the nearest // (voice3) × duty
/** (meetroom) the team meeting room (src/interiors/meetroom.ts, 12 seats): everyone at the table hears everyone */
export const VOICE_MEET_ROOM = "meetroom";
export const VOICE_MEET_PEERS = 11;
/**
 * (meetroom) Open mic in the meeting room (the player's own choice, persisted, default off): while they are inside
 * the room with it on and not muted (T / TALK toggles mute there) their microphone is live without holding T.
 */
export function meetMicLive(inMeet: boolean, optOn: boolean, muted: boolean, hasMic: boolean): boolean {
  return inMeet && optOn && !muted && hasMic;
}

/**
 * With open mic the player has one mute, carried through the meeting room's door: muted outside, the room's open
 * mic starts muted (muted means nothing leaves); muted or unmuted in the room, they come out the same. With
 * push-to-talk there is no mute to carry: the room mic starts live, as the player chose it.
 */
export function meetMuteOnEntry(mode: string, openMuted: boolean): boolean {
  return mode === "open" && openMuted;
}
export function openMuteOnLeave(mode: string, meetMuted: boolean, openMuted: boolean): boolean {
  return mode === "open" ? meetMuted : openMuted;
}

/**
 * A live call partner hears the microphone unless the call is muted or the player's own open-mic mute is on: in
 * the meeting room that mute is the room's (it carries through the door), outside it is the open mic's. Push-to-talk
 * has no such mute: a call hears it as before.
 */
export function callHearsMic(hasMic: boolean, mode: string, callMuted: boolean, inMeet: boolean, meetMuted: boolean, openMuted: boolean): boolean {
  const ownMute = mode === "open" && (inMeet ? meetMuted : openMuted);
  return hasMic && mode !== "listen" && !callMuted && !ownMute;
}

/** What the mic chip shows: the room open mic first, then the player's own open mic (T mutes it), then push-to-talk. */
export type MicChip = "listen" | "room-live" | "room-muted" | "open-live" | "open-quiet" | "open-muted" | "live" | "idle";
export function micChip(canTalk: boolean, roomMic: boolean, mode: string, openMuted: boolean, on: boolean): MicChip {
  if (!canTalk) return "listen";
  if (roomMic) return on ? "room-live" : "room-muted";
  if (mode === "open") return openMuted ? "open-muted" : on ? "open-live" : "open-quiet";
  return on ? "live" : "idle";
}
// constant strings: the chip is decided every frame and must not build a new one each time
const CHIP_DESK: Record<MicChip, string> = {
  listen: "Listening",
  "room-live": "Room mic live · T mutes",
  "room-muted": "Room mic muted · T",
  "open-live": "Mic live · T mutes",
  "open-quiet": "Mic open · T mutes",
  "open-muted": "Mic muted · T",
  live: "Mic live",
  idle: "Mic · hold T",
};
const CHIP_TOUCH: Record<MicChip, string> = {
  listen: "Listening",
  "room-live": "Room mic live · Talk mutes",
  "room-muted": "Room mic muted · Talk",
  "open-live": "Mic live · tap mutes",
  "open-quiet": "Mic open · tap mutes",
  "open-muted": "Mic muted · tap",
  live: "Mic live",
  idle: "Mic",
};
export function micChipText(c: MicChip, touch: boolean): string {
  return (touch ? CHIP_TOUCH : CHIP_DESK)[c];
}
/** a click or tap on the chip mutes and unmutes the player's own open mic (the room mic keeps T / Talk) */
export function micChipToggles(c: MicChip): boolean {
  return c === "open-live" || c === "open-quiet" || c === "open-muted";
}
/**
 * What the touch Talk button does: hold to talk, or, with the player's own open mic already open, a tap mutes and
 * unmutes. Before the microphone is open a press asks for it, as on push-to-talk.
 */
export function talkPill(roomMic: boolean, mode: string, hasMic: boolean, openMuted: boolean): "talk" | "mute" | "unmute" {
  if (roomMic || mode !== "open" || !hasMic) return "talk";
  return openMuted ? "unmute" : "mute";
}
/** (meetroom) how many voice connections a player keeps, by the interior they are in */
export function voicePeerLimit(interior?: string | null): number {
  return interior === VOICE_MEET_ROOM ? VOICE_MEET_PEERS : VOICE_MAX_PEERS;
}
/** (meetroom) the budget reservation for a credential minted for a player in this interior */
export function voiceReserveBytes(interior?: string | null): number {
  return Math.round(VOICE_TTL_S * (voicePeerLimit(interior) + 1) * 2 * 7000 * VOICE_DUTY); // (voice3) × duty
}
/** default caps of the guard (GB = 1e9 bytes); the free allowance is 1,000 GB / month shared by TURN + SFU */
export const VOICE_MONTH_GB = 700;
export const VOICE_DAY_GB = 25;

export type SignalKind = "o" | "a" | "b" | "r";
const KINDS = new Set(["o", "a", "b", "r"]);

/** A relay candidate line ("a=candidate:…" in SDP or bare "candidate:…"): foundation component transport priority addr port typ relay … */
const RELAY_RE = /^(a=)?candidate:[^\s]+ \d+ (udp|tcp) \d+ [^\s]+ \d+ typ relay(\s|$)/i;

export function isRelayCandidate(line: string): boolean {
  return RELAY_RE.test(line.trim());
}

/** Blank the related address / port of a relay candidate (it is the client's own public / local address). */
export function scrubCandidate(line: string): string {
  return line.replace(/ raddr [^\s]+/i, " raddr 0.0.0.0").replace(/ rport \d+/i, " rport 0");
}

/**
 * Keep only what a relay-only audio session needs: relay candidates (raddr scrubbed), no host / srflx / prflx /
 * mDNS candidates, no addresses in c= / o= / a=rtcp. Returns null if it is not an SDP or too long; `relay` = how
 * many relay candidates remain (an offer / answer with 0 is useless and is not sent).
 */
export function filterSdp(sdp: unknown): { sdp: string; relay: number } | null {
  if (typeof sdp !== "string" || sdp.length > VOICE_SDP_MAX || !sdp.startsWith("v=0")) return null;
  const out: string[] = [];
  let relay = 0;
  for (const raw of sdp.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    if (/[^\x20-\x7e]/.test(line)) return null; // SDP is ASCII
    if (/^a=candidate:/i.test(line)) {
      if (!isRelayCandidate(line)) continue;
      out.push(scrubCandidate(line));
      relay++;
      continue;
    }
    if (/^c=/i.test(line)) {
      out.push("c=IN IP4 0.0.0.0");
      continue;
    }
    if (/^o=/i.test(line)) {
      const f = line.split(" ");
      if (f.length >= 6) (f[f.length - 1] = "127.0.0.1"), (f[f.length - 2] = "IP4");
      out.push(f.join(" "));
      continue;
    }
    if (/^a=rtcp:/i.test(line)) continue; // "a=rtcp:9 IN IP4 x" (rtcp-mux is used anyway)
    out.push(line);
  }
  return { sdp: out.join("\r\n") + "\r\n", relay };
}

/** Every candidate in an SDP (for tests / self-checks). */
export function sdpCandidates(sdp: string): string[] {
  return sdp.split(/\r?\n/).filter((l) => /^a=candidate:/i.test(l));
}

/** true if the SDP could reveal a non-relay address (used by the e2e privacy check). */
export function sdpLeaks(sdp: string): string | null {
  for (const l of sdp.split(/\r?\n/)) {
    if (/^a=candidate:/i.test(l)) {
      if (!isRelayCandidate(l)) return l;
      const m = / raddr ([^\s]+)/i.exec(l);
      if (m && m[1] !== "0.0.0.0" && m[1] !== "::") return l;
    }
    if (/^c=/i.test(l) && !/^c=IN IP[46] (0\.0\.0\.0|::)$/i.test(l)) return l;
    if (/\.local(\s|$)/i.test(l)) return l;
  }
  return null;
}

/** Opus tuned for voice: mono, DTX (no packets in silence), in-band FEC, capped bitrate. Applied to the SDP we send
 *  (its fmtp tells the OTHER side's encoder how to send to us). */
export function tuneOpus(sdp: string, maxKbps = 28): string {
  const m = /^a=rtpmap:(\d+) opus\/48000[^\r\n]*$/im.exec(sdp);
  if (!m) return sdp;
  const pt = m[1];
  const want = `stereo=0;sprop-stereo=0;usedtx=1;useinbandfec=1;maxaveragebitrate=${maxKbps * 1000}`;
  const re = new RegExp(`^a=fmtp:${pt} (.*)$`, "im");
  if (re.test(sdp))
    return sdp.replace(re, (_l, params: string) => {
      const keep = params.split(";").filter((p) => p && !/^(stereo|sprop-stereo|usedtx|useinbandfec|maxaveragebitrate)=/i.test(p.trim()));
      return `a=fmtp:${pt} ${[...keep, want].join(";")}`;
    });
  return sdp.replace(m[0], `${m[0]}\r\na=fmtp:${pt} ${want}`);
}

/** Validate a client "d" message (after the tag). */
export function validSignal(m: unknown[], from = 1): { to: number; kind: SignalKind; sdp: string } | null {
  const to = m[from],
    kind = m[from + 1],
    sdp = m[from + 2] ?? "";
  if (typeof to !== "number" || !Number.isInteger(to) || to <= 0 || to > 1000) return null;
  if (typeof kind !== "string" || !KINDS.has(kind)) return null;
  if (typeof sdp !== "string" || sdp.length > VOICE_SDP_MAX) return null;
  if ((kind === "o" || kind === "a") && !sdp) return null;
  if ((kind === "b" || kind === "r") && sdp) return null;
  return { to, kind: kind as SignalKind, sdp };
}

/** Only TURN urls survive (no STUN: with relay-only ICE it is useless, and nothing else belongs there). */
export function cleanIceServers(list: unknown): { urls: string[]; username: string; credential: string }[] {
  const out: { urls: string[]; username: string; credential: string }[] = [];
  const arr = Array.isArray(list) ? list : list && typeof list === "object" ? [list] : [];
  for (const s of arr) {
    if (!s || typeof s !== "object") continue;
    const o = s as { urls?: unknown; username?: unknown; credential?: unknown };
    const urls = (Array.isArray(o.urls) ? o.urls : [o.urls]).filter((u): u is string => typeof u === "string" && /^turns?:[^\s]{3,200}$/i.test(u));
    if (urls.length && typeof o.username === "string" && typeof o.credential === "string" && o.username.length < 300 && o.credential.length < 300)
      out.push({ urls: urls.slice(0, 8), username: o.username, credential: o.credential });
  }
  return out.slice(0, 4);
}

/**
 * (voice2) What a T press does. Feature off (or a synthetic key, e.g. the touch Chat button): "chat", as always.
 * Feature on: "talk" (the first press asks for the microphone) unless voice is off, the player chose listen only,
 * or the microphone was refused this session: then "none".
 */
export function tKeyAction(featureOn: boolean, trusted: boolean, voiceOn: boolean, mode: string, micDenied: boolean): "chat" | "talk" | "none" {
  if (!featureOn || !trusted) return "chat";
  if (!voiceOn || mode === "listen" || micDenied) return "none";
  return "talk";
}

/** (voice2) Two players connect only if at least one of them has a microphone open (two listeners never do). */
export function needsLink(meTalker: boolean, themTalker: boolean): boolean {
  return meTalker || themTalker;
}

// ------------------------------------------------------------------ who to connect to

export interface VoiceCand {
  id: number;
  /** metres; Infinity = not hearable (different interiors) */
  d: number;
}

/**
 * The set of players to be connected to: keep current peers up to VOICE_DROP_M, add new ones up to VOICE_CONNECT_M,
 * nearest first, at most `max`.
 */
export function pickPeers(cands: VoiceCand[], current: Set<number>, max = VOICE_MAX_PEERS): Set<number> {
  const ok = cands.filter((c) => Number.isFinite(c.d) && c.d <= (current.has(c.id) ? VOICE_DROP_M : VOICE_CONNECT_M));
  ok.sort((a, b) => a.d - b.d || a.id - b.id);
  return new Set(ok.slice(0, max).map((c) => c.id));
}

/** Voice level by distance (m): full up to 3 m, then falls off to 0 at VOICE_DROP_M. Muffled = through a wall / door. */
export function voiceGain(d: number, muffled: boolean): number {
  if (!Number.isFinite(d)) return 0;
  const k = d <= 3 ? 1 : Math.max(0, 1 - (d - 3) / (VOICE_DROP_M - 3));
  return k * k * (muffled ? 0.45 : 1);
}

// ------------------------------------------------------------------ budget guard (worker)

export interface BudgetState {
  /** "YYYY-MM-DD" (UTC) -> bytes reserved that day (the estimate, used alone when there is no analytics) */
  days: Record<string, number>;
  /** (optional) real TURN egress from Cloudflare analytics: last 30 days, today (UTC), and when it was read (ms) */
  real?: number;
  realDay?: number;
  realT?: number;
  /** (voice2) recent reservations [ms, bytes]: with analytics, the ones its last read cannot have seen yet count on top */
  pend?: [number, number][];
}

export const dayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** (voice2) a reservation still counts on top of the real figure while its credential may be in use after that read */
const PEND_SLACK_MS = VOICE_TTL_S * 1000 + 5 * 60_000;
/** (voice3) the real figure counts alone (plus what it cannot have seen yet) while it is this fresh (read every 15 min) */
export const VOICE_REAL_FRESH_MS = 3600_000;

/** (voice3) which figure the guard measures with: the fresh real one, a stale real one (max with the estimate), or the estimate alone */
export function budgetSource(st: BudgetState, now: number): "real" | "stale" | "estimate" {
  if (st.realT === undefined || st.real === undefined) return "estimate";
  return now - st.realT <= VOICE_REAL_FRESH_MS ? "real" : "stale";
}

/**
 * Reserve `bytes` for a new credential if the 30-day and today's totals stay under the caps. Mutates `st` only when
 * it succeeds.
 *  - With a real figure from Cloudflare analytics (realT set): used = real bytes + every reservation made since
 *    (realT - credential lifetime - 5 min), i.e. what the read cannot include yet. (voice2: default-on voice would
 *    otherwise run out of a pure worst-case estimate within ~80 player-hours a day.)
 *  - Without (no analytics configured, or no read yet): the sum of all reservations (the estimate) is the measure.
 *  - (voice3) With a real figure older than VOICE_REAL_FRESH_MS (reads failing): max(that + reservations since, estimate).
 */
export function reserveBudget(st: BudgetState, now: number, bytes: number, monthGb = VOICE_MONTH_GB, dayGb = VOICE_DAY_GB): boolean {
  const cut = dayKey(now - 29 * 86_400_000);
  for (const k of Object.keys(st.days)) if (k < cut) delete st.days[k];
  st.pend = (st.pend ?? []).filter(([t]) => now - t < 2 * PEND_SLACK_MS + 3600_000);
  const today = dayKey(now);
  // the estimate: every reservation of the last 30 days / today
  let estMonth = 0;
  for (const v of Object.values(st.days)) estMonth += v;
  const estDay = st.days[today] ?? 0;
  let month = estMonth,
    day = estDay;
  const src = budgetSource(st, now);
  if (src !== "estimate") {
    let pending = 0;
    for (const [t, b] of st.pend) if (t > st.realT! - PEND_SLACK_MS) pending += b;
    month = st.real! + pending;
    day = (dayKey(st.realT!) === today ? (st.realDay ?? 0) : 0) + pending;
    // (voice3) a stale real figure: whichever says more, it plus what came since, or the estimate (voice keeps running)
    if (src === "stale") (month = Math.max(month, estMonth)), (day = Math.max(day, estDay));
  }
  if (month + bytes > monthGb * 1e9 || day + bytes > dayGb * 1e9) return false;
  st.days[today] = (st.days[today] ?? 0) + bytes;
  st.pend.push([now, bytes]);
  return true;
}

// ------------------------------------------------------------------ (call) phone calls between two players

/**
 * (call) Wire: client -> server ["z", op, to, reason?]  op: "ring" | "cancel" | "accept" | "decline" | "hangup"
 *            server -> client ["Z", op, peer, extra?]   op: "ring" (extra = caller nick) | "ringing" | "cancel" |
 *            "accept" | "live" | "decline" (extra "u" = not available) | "hangup" | "fail" (extra = why).
 * An accepted call lets the two exchange signalling ("d" with a 5th element "c") at any distance in the room.
 */
export const CALL_RING_MS = 25_000; // server: an unanswered ring expires (clients give up at 20 s)
export const CALL_RING_MIN_MS = 10_000; // one ring per caller per 10 s
export const CALL_REDIAL_MS = 30_000; // no re-ringing the same player within 30 s of a decline
export type CallOpName = "ring" | "cancel" | "accept" | "decline" | "hangup";
const CALL_OPS = new Set<string>(["ring", "cancel", "accept", "decline", "hangup"]);
export interface CallState {
  peer: number;
  st: "out" | "in" | "live";
  t: number;
}
/** per-player call bookkeeping (the worker keeps it in its per-connection voice state) */
export interface CallSlot {
  call?: CallState | null;
  ringT?: number;
  noRing?: Map<number, number>;
}
export interface CallSide {
  id: number;
  /** voice chat on (a player with voice off cannot be called or call) */
  voice: boolean;
  s: CallSlot;
}

export function validCall(m: unknown[], from = 1): { op: CallOpName; to: number; reason: string } | null {
  const op = m[from],
    to = m[from + 1],
    r = m[from + 2] ?? "";
  if (typeof op !== "string" || !CALL_OPS.has(op)) return null;
  if (typeof to !== "number" || !Number.isInteger(to) || to <= 0 || to > 1000) return null;
  if (r !== "" && r !== "u") return null;
  return { op: op as CallOpName, to, reason: r as string };
}

/** the call a side is in right now (an unanswered ring older than CALL_RING_MS no longer counts) */
export function activeCall(s: CallSlot, now: number): CallState | null {
  const c = s.call;
  return c && (c.st === "live" || now - c.t < CALL_RING_MS) ? c : null;
}

/** both sides agree they are in a live call with each other: only then may signalling skip the range check */
export function callLinked(a: CallSide, b: CallSide, now: number): boolean {
  const ca = activeCall(a.s, now),
    cb = activeCall(b.s, now);
  return !!ca && !!cb && ca.st === "live" && cb.st === "live" && ca.peer === b.id && cb.peer === a.id;
}

/**
 * (call) The server's call state machine for one message from `a` about `b` (null = not in the room). Mutates both
 * slots; returns what to send to each side (the worker adds the caller's nick to "ring").
 */
export function callOp(op: CallOpName, a: CallSide, b: CallSide | null, now: number, reason = ""): { toA?: unknown[]; toB?: unknown[] } {
  const bid = b?.id ?? 0;
  const ca = activeCall(a.s, now),
    cb = b ? activeCall(b.s, now) : null;
  const end = () => {
    a.s.call = null;
    if (b && cb?.peer === a.id) b.s.call = null;
  };
  switch (op) {
    case "ring":
      if (!a.voice) return { toA: ["Z", "fail", bid, "off"] };
      if (ca) return { toA: ["Z", "fail", bid, "busy"] };
      if (now - (a.s.ringT ?? -Infinity) < CALL_RING_MIN_MS) return { toA: ["Z", "fail", bid, "rate"] };
      if (!b || b.id === a.id || !b.voice) return { toA: ["Z", "fail", bid, "unavailable"] };
      if (cb) return { toA: ["Z", "fail", bid, "busy"] };
      if (now - (a.s.noRing?.get(b.id) ?? -Infinity) < CALL_REDIAL_MS) return { toA: ["Z", "fail", bid, "declined"] };
      a.s.ringT = now;
      a.s.call = { peer: b.id, st: "out", t: now };
      b.s.call = { peer: a.id, st: "in", t: now };
      return { toA: ["Z", "ringing", b.id], toB: ["Z", "ring", a.id] };
    case "cancel":
      if (!b || ca?.st !== "out" || ca.peer !== b.id) return {};
      end();
      return { toB: ["Z", "cancel", a.id] };
    case "accept":
      if (!b || ca?.st !== "in" || ca.peer !== b.id || cb?.st !== "out" || cb.peer !== a.id || !a.voice || !b.voice) {
        if (ca?.peer === bid) a.s.call = null;
        return { toA: ["Z", "hangup", bid] };
      }
      a.s.call = { peer: b.id, st: "live", t: now };
      b.s.call = { peer: a.id, st: "live", t: now };
      return { toA: ["Z", "live", b.id], toB: ["Z", "accept", a.id] };
    case "decline":
      if (!b || ca?.st !== "in" || ca.peer !== b.id) return {};
      end();
      (b.s.noRing ??= new Map()).set(a.id, now);
      if (b.s.noRing.size > 32) for (const [k, t] of b.s.noRing) if (now - t > CALL_REDIAL_MS) b.s.noRing.delete(k);
      return { toB: reason === "u" ? ["Z", "decline", a.id, "u"] : ["Z", "decline", a.id] };
    case "hangup":
      if (!b || !ca || ca.peer !== b.id) return {};
      end();
      return { toB: ["Z", "hangup", a.id] };
  }
  return {};
}
