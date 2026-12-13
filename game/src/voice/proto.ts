/**
 * Shared, DOM-free rules for proximity voice chat: used by the client (src/voice) AND the worker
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

export const VOICE_CONNECT_M = 35;
export const VOICE_DROP_M = 50;
export const VOICE_MAX_PEERS = 6;
/** server: signalling only between players this close (cm; drop range + lag slack) */
export const VOICE_SERVER_RANGE_CM = 6500;
export const VOICE_PAIR_KEEP_MS = 30 * 60_000;
export const VOICE_SDP_MAX = 4000;
/** longest raw "d" message the room accepts (the room's normal cap is MAX_MSG_BYTES = 1 KB) */
export const VOICE_MSG_MAX = 4200;
export const VOICE_TTL_S = 20 * 60;
/** one credential request per this many ms per connection */
export const VOICE_CRED_MIN_MS = 20_000;
export const VOICE_DUTY = 0.15;
export const VOICE_RESERVE_BYTES = Math.round(VOICE_TTL_S * (VOICE_MAX_PEERS + 1) * 2 * 7000 * VOICE_DUTY);
export const VOICE_MEET_ROOM = "meetroom";
/** the stand-up room or one of its sisters beside other hotels (interiors/meetroom.ts MEET_SITES) */
export const isMeetRoom = (interior?: string | null): boolean => interior === VOICE_MEET_ROOM || (!!interior && interior.startsWith("meetroom-"));
/**
 * Screen share limits. The picture rides the same relay-only links as the voices, so it costs relay egress that the
 * credential ledger does not count: it is kept tiny (a slide-deck frame rate; one stream per player in the room, so about 3.3 Mbit/s at the full 11 other players) and stops by itself.
 */
export const SCREEN_KBPS = 300;
export const SCREEN_FPS = 5;
export const SCREEN_MAX_W = 1280;
export const SCREEN_MAX_MS = 10 * 60_000;
// Capability bits a client announces with voice on ("a" and "A" carry them as the last field); an old client sends none.
/** can show a shared screen on the wall: only these players are sent video */
export const VOICE_CAP_SCREEN = 1;
/** may share a screen (SCREEN_SHARE_ENABLED on its client): only these credentials reserve a share's relay egress */
export const VOICE_CAP_SHARE = 2;
/** relay bytes a screen stream costs per second on one link */
export const SCREEN_BYTES_PER_S = SCREEN_KBPS * 125;
/** share of a credential's life a share may run: one full-length share per credential */
export const SCREEN_DUTY = SCREEN_MAX_MS / 1000 / VOICE_TTL_S;

/** does this SDP offer a video line the sender sends on (a=sendonly in its m=video section)? */
export function videoSendonly(sdp: string): boolean {
  let video = false;
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith("m=")) video = line.startsWith("m=video");
    else if (video && line.trim() === "a=sendonly") return true;
  }
  return false;
}

/**
 * Trim an SDP with a video section so it fits the signalling cap: header extensions and every feedback type but
 * nack / pli go (the browser needs none of them for one low-rate VP8 stream). Audio sections pass untouched.
 */
export function shrinkVideoSdp(sdp: string): string {
  let video = false;
  const out: string[] = [];
  for (const line of sdp.split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith("m=")) video = line.startsWith("m=video");
    if (video && (/^a=extmap:/i.test(line) || (/^a=rtcp-fb:/i.test(line) && !/ nack( pli)?$/i.test(line)))) continue;
    out.push(line);
  }
  return out.join("\r\n") + "\r\n";
}
export const VOICE_MEET_PEERS = 11;
export function meetMicLive(inMeet: boolean, optOn: boolean, muted: boolean, hasMic: boolean): boolean {
  return inMeet && optOn && !muted && hasMic;
}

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
export function micChipToggles(c: MicChip): boolean {
  return c === "open-live" || c === "open-quiet" || c === "open-muted";
}
export function talkPill(roomMic: boolean, mode: string, hasMic: boolean, openMuted: boolean): "talk" | "mute" | "unmute" {
  if (roomMic || mode !== "open" || !hasMic) return "talk";
  return openMuted ? "unmute" : "mute";
}
export function voicePeerLimit(interior?: string | null): number {
  return isMeetRoom(interior) ? VOICE_MEET_PEERS : VOICE_MAX_PEERS;
}
export function voiceReserveBytes(interior?: string | null, screen = false): number {
  const voice = VOICE_TTL_S * (voicePeerLimit(interior) + 1) * 2 * 7000 * VOICE_DUTY;
  // only for a player whose client can share: their relay may carry one stream to every other player in the room
  const video = screen && isMeetRoom(interior) ? VOICE_TTL_S * VOICE_MEET_PEERS * SCREEN_BYTES_PER_S * SCREEN_DUTY : 0;
  return Math.round(voice + video);
}
export const VOICE_MONTH_GB = 700;
export const VOICE_DAY_GB = 25;

export type SignalKind = "o" | "a" | "b" | "r";
const KINDS = new Set(["o", "a", "b", "r"]);

const RELAY_RE = /^(a=)?candidate:[^\s]+ \d+ (udp|tcp) \d+ [^\s]+ \d+ typ relay(\s|$)/i;

export function isRelayCandidate(line: string): boolean {
  return RELAY_RE.test(line.trim());
}

export function scrubCandidate(line: string): string {
  return line.replace(/ raddr [^\s]+/i, " raddr 0.0.0.0").replace(/ rport \d+/i, " rport 0");
}

export function filterSdp(sdp: unknown): { sdp: string; relay: number } | null {
  if (typeof sdp !== "string" || sdp.length > VOICE_SDP_MAX || !sdp.startsWith("v=0")) return null;
  const out: string[] = [];
  let relay = 0;
  for (const raw of sdp.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    if (/[^\x20-\x7e]/.test(line)) return null;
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
    if (/^a=rtcp:/i.test(line)) continue;
    out.push(line);
  }
  return { sdp: out.join("\r\n") + "\r\n", relay };
}

export function sdpCandidates(sdp: string): string[] {
  return sdp.split(/\r?\n/).filter((l) => /^a=candidate:/i.test(l));
}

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
 * What a T press does. Feature off (or a synthetic key, e.g. the touch Chat button): "chat", as always.
 * Feature on: "talk" (the first press asks for the microphone) unless voice is off, the player chose listen only,
 * or the microphone was refused this session: then "none".
 */
export function tKeyAction(featureOn: boolean, trusted: boolean, voiceOn: boolean, mode: string, micDenied: boolean): "chat" | "talk" | "none" {
  if (!featureOn || !trusted) return "chat";
  if (!voiceOn || mode === "listen" || micDenied) return "none";
  return "talk";
}

/** Two players connect only if at least one of them has a microphone open (two listeners never do). */
export function needsLink(meTalker: boolean, themTalker: boolean): boolean {
  return meTalker || themTalker;
}

export interface VoiceCand {
  id: number;
  /** metres; Infinity = not hearable (different interiors) */
  d: number;
}

export function pickPeers(cands: VoiceCand[], current: Set<number>, max = VOICE_MAX_PEERS): Set<number> {
  const ok = cands.filter((c) => Number.isFinite(c.d) && c.d <= (current.has(c.id) ? VOICE_DROP_M : VOICE_CONNECT_M));
  ok.sort((a, b) => a.d - b.d || a.id - b.id);
  return new Set(ok.slice(0, max).map((c) => c.id));
}

export function voiceGain(d: number, muffled: boolean): number {
  if (!Number.isFinite(d)) return 0;
  const k = d <= 3 ? 1 : Math.max(0, 1 - (d - 3) / (VOICE_DROP_M - 3));
  return k * k * (muffled ? 0.45 : 1);
}

export interface BudgetState {
  days: Record<string, number>;
  /** real TURN egress from Cloudflare analytics: last 30 days, today (UTC), and when it was read (ms) */
  real?: number;
  realDay?: number;
  realT?: number;
  /** recent reservations [ms, bytes]: with analytics, the ones its last read cannot have seen yet count on top */
  pend?: [number, number][];
}

export const dayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const PEND_SLACK_MS = VOICE_TTL_S * 1000 + 5 * 60_000;
export const VOICE_REAL_FRESH_MS = 3600_000;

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
    if (src === "stale") (month = Math.max(month, estMonth)), (day = Math.max(day, estDay));
  }
  if (month + bytes > monthGb * 1e9 || day + bytes > dayGb * 1e9) return false;
  st.days[today] = (st.days[today] ?? 0) + bytes;
  st.pend.push([now, bytes]);
  return true;
}

/**
 * Wire: client -> server ["z", op, to, reason?]  op: "ring" | "cancel" | "accept" | "decline" | "hangup" | "invite"
 *            server -> client ["Z", op, peer, extra?]   op: "ring" (extra = caller nick, then "g" for an invitation
 *            into a group call) | "ringing" | "cancel" | "accept" | "live" | "decline" (extra "u" = not available) |
 *            "hangup" (that player left the call) | "join" (that player joined the live call) | "fail" (extra = why).
 * An accepted call lets its players exchange signalling ("d" with a 5th element "c") at any distance in the room.
 * Group call: a player in a live call sends "invite" for another player in the room, who rings like for a normal call
 * and joins on "accept". The server then tells everyone with "join". Up to CALL_MAX players, every pair connected
 * (a mesh, like proximity voice). Only clients with FX_GROUPCALL are invited, and only into a call whose players all have it.
 */
export const CALL_RING_MS = 25_000;
export const CALL_RING_MIN_MS = 10_000;
export const CALL_REDIAL_MS = 30_000;
/** most players in one call, counting yourself */
export const CALL_MAX = 6;
export const CALL_INVITE_MIN_MS = 2000;
export type CallOpName = "ring" | "cancel" | "accept" | "decline" | "hangup" | "invite";
const CALL_OPS = new Set<string>(["ring", "cancel", "accept", "decline", "hangup", "invite"]);
export interface CallState {
  peer: number;
  st: "out" | "in" | "live";
  t: number;
  /** live: the other players in the call besides peer */
  grp?: number[];
  /** in: this ring is an invitation into peer's live call */
  g?: 1;
}
export interface CallSlot {
  call?: CallState | null;
  ringT?: number;
  invT?: number;
  noRing?: Map<number, number>;
}
export interface CallSide {
  id: number;
  voice: boolean;
  /** the client understands group calls (FX_GROUPCALL); an older one would end up stuck in one */
  group?: boolean;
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

export function activeCall(s: CallSlot, now: number): CallState | null {
  const c = s.call;
  return c && (c.st === "live" || now - c.t < CALL_RING_MS) ? c : null;
}

/** every other player in this call (a ringing call has just the one) */
export function callOthers(c: CallState): number[] {
  return c.st === "live" && c.grp ? [c.peer, ...c.grp] : [c.peer];
}

function setOthers(c: CallState, ids: number[]): void {
  c.peer = ids[0];
  if (ids.length > 1) c.grp = ids.slice(1);
  else delete c.grp;
}

/** both sides agree they are in the same live call: only then may signalling skip the range check */
export function callLinked(a: CallSide, b: CallSide, now: number): boolean {
  const ca = activeCall(a.s, now),
    cb = activeCall(b.s, now);
  return !!ca && !!cb && ca.st === "live" && cb.st === "live" && callOthers(ca).includes(b.id) && callOthers(cb).includes(a.id);
}

export interface CallResult {
  toA?: unknown[];
  toB?: unknown[];
  /** further messages, to other players in the call: [player id, message] */
  also?: [number, unknown[]][];
  /** every player whose call state changed besides a and b (the room saves their connections) */
  touched?: number[];
}
export type CallFind = (id: number) => CallSide | null;

/** a leaves its call: each other player drops a, and a call left with nobody ends */
function leaveCall(a: CallSide, ca: CallState, find: CallFind, now: number): CallResult {
  const res: CallResult = { also: [], touched: [] };
  a.s.call = null;
  for (const id of callOthers(ca)) {
    const o = find(id);
    const c = o && activeCall(o.s, now);
    if (!o || !c) continue;
    if (c.st === "live") {
      const rest = callOthers(c).filter((x) => x !== a.id);
      if (rest.length === callOthers(c).length) continue;
      if (rest.length) setOthers(c, rest);
      else o.s.call = null;
    } else if (c.peer === a.id) o.s.call = null;
    else continue;
    res.also!.push([id, ["Z", "hangup", a.id]]);
    res.touched!.push(id);
  }
  return res;
}

export function callOp(op: CallOpName, a: CallSide, b: CallSide | null, now: number, reason = "", find?: CallFind): CallResult {
  const bid = b?.id ?? 0;
  const ca = activeCall(a.s, now),
    cb = b ? activeCall(b.s, now) : null;
  const lookup: CallFind = (id) => (id === a.id ? a : id === bid ? b : (find?.(id) ?? null));
  const end = () => {
    a.s.call = null;
    if (b && cb?.peer === a.id) b.s.call = null;
  };
  switch (op) {
    case "ring":
      if (!a.voice) return { toA: ["Z", "fail", bid, "off"] };
      if (ca) return { toA: ["Z", "fail", bid, "busy"] };
      if (now - (a.s.ringT ?? -Infinity) < CALL_RING_MIN_MS) return { toA: ["Z", "fail", bid, "rate"] };
      // a callee with voice off still rings: the new client offers to turn it on, an older one declines as unavailable
      if (!b || b.id === a.id) return { toA: ["Z", "fail", bid, "unavailable"] };
      if (cb) return { toA: ["Z", "fail", bid, "busy"] };
      if (now - (a.s.noRing?.get(b.id) ?? -Infinity) < CALL_REDIAL_MS) return { toA: ["Z", "fail", bid, "declined"] };
      a.s.ringT = now;
      a.s.call = { peer: b.id, st: "out", t: now };
      b.s.call = { peer: a.id, st: "in", t: now };
      return { toA: ["Z", "ringing", b.id], toB: ["Z", "ring", a.id] };
    case "invite": {
      if (ca?.st !== "live" || !a.voice) return { toA: ["Z", "fail", bid, "unavailable"] };
      if (!b || b.id === a.id || callOthers(ca).includes(b.id) || !a.group || !b.group) return { toA: ["Z", "fail", bid, "unavailable"] };
      if (callOthers(ca).some((id) => !lookup(id)?.group)) return { toA: ["Z", "fail", bid, "unavailable"] };
      if (callOthers(ca).length + 1 >= CALL_MAX) return { toA: ["Z", "fail", bid, "full"] };
      if (now - (a.s.invT ?? -Infinity) < CALL_INVITE_MIN_MS) return { toA: ["Z", "fail", bid, "rate"] };
      if (cb) return { toA: ["Z", "fail", bid, "busy"] };
      if (now - (a.s.noRing?.get(b.id) ?? -Infinity) < CALL_REDIAL_MS) return { toA: ["Z", "fail", bid, "declined"] };
      a.s.invT = now;
      b.s.call = { peer: a.id, st: "in", t: now, g: 1 };
      return { toA: ["Z", "ringing", b.id], toB: ["Z", "ring", a.id, "g"] };
    }
    case "cancel":
      if (!b || ca?.st !== "out" || ca.peer !== b.id) return {};
      end();
      return { toB: ["Z", "cancel", a.id] };
    case "accept": {
      if (ca?.st === "in" && ca.g && b && ca.peer === b.id && cb?.st === "live" && a.voice && b.voice && callOthers(cb).length + 1 < CALL_MAX) {
        const members = [b.id, ...callOthers(cb).filter((x) => x !== b.id)];
        const res: CallResult = { toA: ["Z", "live", b.id], also: [], touched: [] };
        a.s.call = { peer: b.id, st: "live", t: now };
        setOthers(a.s.call, members);
        for (const id of members) {
          const o = lookup(id);
          const c = o && activeCall(o.s, now);
          if (!o || !c || c.st !== "live") continue;
          setOthers(c, [...callOthers(c), a.id]);
          res.also!.push([id, ["Z", "join", a.id]]);
          if (id !== b.id) res.also!.push([a.id, ["Z", "join", id]]), res.touched!.push(id);
        }
        return res;
      }
      if (!b || ca?.st !== "in" || ca.g || ca.peer !== b.id || cb?.st !== "out" || cb.peer !== a.id || !a.voice || !b.voice) {
        if (ca?.peer === bid) a.s.call = null;
        return { toA: ["Z", "hangup", bid] };
      }
      a.s.call = { peer: b.id, st: "live", t: now };
      b.s.call = { peer: a.id, st: "live", t: now };
      return { toA: ["Z", "live", b.id], toB: ["Z", "accept", a.id] };
    }
    case "decline":
      if (!b || ca?.st !== "in" || ca.peer !== b.id) return {};
      a.s.call = null;
      if (!ca.g && cb?.peer === a.id) b.s.call = null;
      (b.s.noRing ??= new Map()).set(a.id, now);
      if (b.s.noRing.size > 32) for (const [k, t] of b.s.noRing) if (now - t > CALL_REDIAL_MS) b.s.noRing.delete(k);
      return { toB: reason === "u" ? ["Z", "decline", a.id, "u"] : ["Z", "decline", a.id] };
    case "hangup": {
      // a live call is left whoever the client named: its tile player may have just left
      if (!ca || (ca.st !== "live" && (!b || ca.peer !== bid))) return {};
      const r = leaveCall(a, ca, lookup, now);
      const mine = r.also!.find(([id]) => id === bid);
      return { toB: mine?.[1], also: r.also!.filter((x) => x !== mine), touched: r.touched!.filter((id) => id !== bid) };
    }
  }
  return {};
}

/** the player's call ended because they left the room or turned voice off: everyone else in it is told */
export function dropCall(a: CallSide, find: CallFind, now: number): CallResult {
  const ca = activeCall(a.s, now);
  if (!ca) return {};
  return leaveCall(a, ca, find, now);
}
