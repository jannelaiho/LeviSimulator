import {
  filterSdp,
  isRelayCandidate,
  tKeyAction,
  needsLink,
  onOffer,
  sdpLeaks,
  tuneOpus,
  shrinkVideoSdp,
  videoSendonly,
  SCREEN_KBPS,
  SCREEN_MAX_MS,
  validSignal,
  cleanIceServers,
  pickPeers,
  voiceGain,
  reserveBudget,
  dayKey,
  budgetSource,
  VOICE_REAL_FRESH_MS,
  VOICE_DUTY,
  VOICE_CONNECT_M,
  VOICE_DROP_M,
  VOICE_RESERVE_BYTES,
  meetMicLive,
  micChip,
  micChipText,
  micChipToggles,
  talkPill,
  meetMuteOnEntry,
  openMuteOnLeave,
  callHearsMic,
  VOICE_MAX_PEERS,
  VOICE_MEET_PEERS,
  voicePeerLimit,
  isMeetRoom,
  voiceReserveBytes,
  validCall,
  activeCall,
  callLinked,
  callOp,
  dropCall,
  CALL_MAX,
  CALL_RING_MS,
  CALL_RING_MIN_MS,
  CALL_REDIAL_MS,
} from "../src/voice/proto.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const SDP = [
  "v=0",
  "o=- 4611731400430051336 2 IN IP4 192.168.1.20",
  "s=-",
  "t=0 0",
  "a=group:BUNDLE 0",
  "m=audio 54321 UDP/TLS/RTP/SAVPF 111",
  "c=IN IP4 203.0.113.5",
  "a=rtcp:9 IN IP4 203.0.113.5",
  "a=candidate:1 1 udp 2122260223 192.168.1.20 54321 typ host generation 0 network-id 1",
  "a=candidate:2 1 udp 2122260223 3f2a1b4c-1111-2222-3333-444455556666.local 54322 typ host generation 0",
  "a=candidate:3 1 udp 1686052607 203.0.113.5 54321 typ srflx raddr 192.168.1.20 rport 54321 generation 0",
  "a=candidate:4 1 udp 1686052607 203.0.113.5 54321 typ prflx raddr 192.168.1.20 rport 54321",
  "a=candidate:5 1 udp 41885439 198.51.100.7 61234 typ relay raddr 203.0.113.5 rport 54321 generation 0 network-cost 999",
  "a=candidate:6 1 tcp 1518280447 192.168.1.20 9 typ host tcptype active generation 0",
  "a=candidate:7 1 udp 25108223 198.51.100.8 50000 typ relay raddr 192.168.1.20 rport 54321 generation 0",
  "a=ice-ufrag:abcd",
  "a=ice-pwd:aaaaaaaaaaaaaaaaaaaaaaaa",
  "a=fingerprint:sha-256 AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89",
  "a=setup:actpass",
  "a=mid:0",
  "a=sendrecv",
  "a=rtcp-mux",
  "a=rtpmap:111 opus/48000/2",
  "a=fmtp:111 minptime=10;useinbandfec=1",
  "",
].join("\r\n");

const f = filterSdp(SDP);
ok(!!f, "a browser offer passes the filter");
const lines = f.sdp.split("\r\n");
const cands = lines.filter((l) => l.startsWith("a=candidate:"));
ok(f.relay === 2 && cands.length === 2, `only the 2 relay candidates survive (${cands.length})`);
ok(
  cands.every((l) => / typ relay /.test(l)),
  "every surviving candidate is typ relay",
);
ok(
  cands.every((l) => / raddr 0\.0\.0\.0 rport 0 /.test(l)),
  "relay raddr / rport (the client's own address) blanked",
);
ok(!/192\.168\.1\.20|203\.0\.113\.5|\.local/.test(f.sdp), "no host, public or mDNS address of the sender anywhere");
ok(lines.includes("c=IN IP4 0.0.0.0") && !lines.some((l) => l.startsWith("a=rtcp:")), "c= line blanked, a=rtcp address line gone");
ok(
  lines.some((l) => l === "o=- 4611731400430051336 2 IN IP4 127.0.0.1"),
  "o= address replaced",
);
ok(sdpLeaks(f.sdp) === null, "sdpLeaks: filtered SDP is clean");
ok(sdpLeaks(SDP) !== null, "sdpLeaks: raw SDP is flagged");
ok(filterSdp(f.sdp).sdp === f.sdp, "filter is idempotent");
const firefoxShare = [
  ...f.sdp.trimEnd().split("\r\n"),
  "m=video 0 UDP/TLS/RTP/SAVPF 120",
  "a=sendonly",
  "a=fmtp:120 max-fs=12288;max-fr=60",
  "a=rtcp-fb:120 nack",
  "a=rtcp-fb:120 nack pli",
  "a=rtcp-fb:121 nack",
  "a=rtcp-fb:126 nack pli",
  "a=rtpmap:126 H264/90000",
  "a=fmtp:126 packetization-mode=1",
  "a=rtcp-fb:* nack",
  "a=rtpmap:120 VP8/90000",
  "",
];
ok(
  filterSdp(firefoxShare.join("\r\n")).sdp === firefoxShare.filter((l) => !/:12[16] /.test(l)).join("\r\n"),
  "a shared screen from Firefox: only lines about formats that are not offered go, or Chrome refuses it",
);
const hostOnly = SDP.split("\r\n")
  .filter((l) => !/typ relay/.test(l))
  .join("\r\n");
ok(filterSdp(hostOnly).relay === 0, "an SDP without relay candidates leaves 0 (the client then sends nothing)");
ok(filterSdp("hello") === null && filterSdp("v=0\r\n" + "a=x\r\n".repeat(2000)) === null && filterSdp(42) === null, "junk / oversize rejected");
ok(filterSdp("v=0\r\na=café\r\n") === null, "non-ASCII rejected");
ok(
  isRelayCandidate("candidate:5 1 udp 41885439 198.51.100.7 61234 typ relay raddr 0.0.0.0 rport 0") &&
    !isRelayCandidate("candidate:1 1 udp 1 10.0.0.1 1 typ host") &&
    !isRelayCandidate("candidate:x 1 udp 1 1.2.3.4 1 typ relayed"),
  "isRelayCandidate",
);

const t = tuneOpus(f.sdp);
ok(/a=fmtp:111 minptime=10;stereo=0;sprop-stereo=0;usedtx=1;useinbandfec=1;maxaveragebitrate=28000/.test(t), "Opus tuned: mono, DTX, FEC, 28 kbps");
ok(/a=fmtp:111 [^\r\n]*\r\n/.test(tuneOpus(SDP.replace("a=fmtp:111 minptime=10;useinbandfec=1\r\n", ""))), "fmtp added when missing");

ok(
  !!validSignal(["d", 3, "o", "v=0"], 1) &&
    !validSignal(["d", 3, "o", ""], 1) &&
    !validSignal(["d", 3, "b", "x"], 1) &&
    !validSignal(["d", 0, "b"], 1) &&
    !validSignal(["d", 3, "z"], 1) &&
    !!validSignal(["d", 3, "b"], 1),
  "validSignal",
);
const ice = cleanIceServers([
  { urls: ["stun:stun.cloudflare.com:3478"] },
  { urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp", "stun:x"], username: "u", credential: "c" },
]);
ok(ice.length === 1 && ice[0].urls.length === 2 && ice[0].urls.every((u) => u.startsWith("turn")), "ICE servers: TURN only, STUN dropped");

const cur = new Set([1]);
ok(
  pickPeers(
    [
      { id: 1, d: 45, same: true },
      { id: 2, d: 40, same: true },
    ],
    cur,
  ).has(1) &&
    !pickPeers(
      [
        { id: 1, d: 45, same: true },
        { id: 2, d: 40, same: true },
      ],
      cur,
    ).has(2),
  "keep a current peer at 45 m, do not start one at 40 m",
);
ok(
  !pickPeers([{ id: 1, d: VOICE_DROP_M + 1, same: true }], cur).has(1) && pickPeers([{ id: 2, d: VOICE_CONNECT_M, same: true }], new Set()).has(2),
  "drop past 50 m, connect at 35 m",
);
const many = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, d: i * 3, same: true }));
const six = pickPeers(many, new Set());
ok(six.size === 6 && [1, 2, 3, 4, 5, 6].every((i) => six.has(i)), "cap: the 6 nearest");
ok(!pickPeers([{ id: 9, d: Infinity, same: true }], new Set([9])).has(9), "different interiors (Infinity) never connect");
ok(
  !pickPeers([{ id: 2, d: 4, same: false }], new Set()).has(2) && pickPeers([{ id: 2, d: 4, same: false }], new Set([2])).has(2),
  "through a door: no first offer (the server would drop it), an existing link stays",
);
ok(onOffer(1, 2, false) === "answer" && onOffer(2, 1, false) === "answer", "an offer that meets none of ours is answered");
ok(
  onOffer(1, 2, true) === "ignore" && onOffer(2, 1, true) === "answerThenOffer",
  "two offers at once: the lower id's stands, the other side answers and offers again",
);
ok(
  voiceGain(1, false) === 1 && voiceGain(VOICE_DROP_M, false) === 0 && voiceGain(20, true) < voiceGain(20, false) && voiceGain(Infinity, false) === 0,
  "falloff + muffle",
);

const st = { days: {} };
const now = Date.UTC(2026, 11, 5, 12);
let n = 0;
while (reserveBudget(st, now, VOICE_RESERVE_BYTES, 700, 25)) n++;
ok(n === Math.floor(25e9 / VOICE_RESERVE_BYTES), `day cap: ${n} credentials (${(VOICE_RESERVE_BYTES / 1e6).toFixed(0)} MB each) then refused`);
const st2 = { days: {} };
for (let d = 0; d < 29; d++) st2.days[dayKey(now - d * 86_400_000)] = 24e9;
ok(!reserveBudget(st2, now + 86_400_000, 24e9, 700, 25) && reserveBudget(st2, now + 86_400_000, 4e9, 700, 25), "rolling 30-day cap: 700 GB");
const st3 = { days: { "2000-01-01": 999e9 } };
ok(reserveBudget(st3, now, 1e9, 700, 25) && !("2000-01-01" in st3.days), "days older than 30 are forgotten");
const st4 = { days: {}, real: 699.5e9, realDay: 1e9, realT: now };
ok(!reserveBudget(st4, now, 1e9, 700, 25), "analytics: the real 30-day figure is the measure (699.5 GB + 1 GB > 700)");
const st5 = { days: {}, real: 10e9, realDay: 2e9, realT: now };
let n5 = 0;
for (let i = 0; i < 1000; i++)
  if (reserveBudget(st5, now + i * 60_000, VOICE_RESERVE_BYTES, 700, 25)) {
    n5++;
    st5.realT = now + i * 60_000;
  }
ok(n5 === 1000, `analytics fresh every minute: 1000 credentials over ~17 h all granted (${n5})`);
const st6 = { days: {}, real: 10e9, realDay: 24.99e9, realT: now };
ok(!reserveBudget(st6, now, VOICE_RESERVE_BYTES, 700, 25), "analytics: today's real 24.99 GB + a reservation > 25 GB day cap");
const st7 = { days: {}, real: 10e9, realDay: 0, realT: now };
let n7 = 0;
while (reserveBudget(st7, now + 1000, VOICE_RESERVE_BYTES, 700, 25)) n7++;
ok(n7 === Math.floor(25e9 / VOICE_RESERVE_BYTES), `analytics stale (no new read): reservations since it pile up to the day cap (${n7})`);

ok(tKeyAction(false, true, true, "ptt", false) === "chat" && tKeyAction(false, true, false, "ptt", false) === "chat", "feature off: T opens chat");
ok(tKeyAction(true, false, true, "ptt", false) === "chat", "a synthetic KeyT (touch Chat button) still opens chat");
ok(
  tKeyAction(true, true, true, "ptt", false) === "talk" && tKeyAction(true, true, true, "open", false) === "talk",
  "voice on (default listener): T talks, the first press asks for the mic",
);
ok(
  tKeyAction(true, true, true, "listen", false) === "none" && tKeyAction(true, true, false, "ptt", false) === "none",
  "listen only / voice off: T does nothing",
);
ok(tKeyAction(true, true, true, "ptt", true) === "none", "microphone refused this session: T does nothing (no nagging)");
ok(needsLink(true, false) && needsLink(false, true) && !needsLink(false, false), "two listeners never connect; a talker and a listener do");

ok(validCall(["z", "ring", 5])?.op === "ring" && validCall(["z", "decline", 5, "u"])?.reason === "u", "validCall: ring / decline u");
ok(
  !validCall(["z", "dial", 5]) &&
    !validCall(["z", "ring", 0]) &&
    !validCall(["z", "ring", 1.5]) &&
    !validCall(["z", "ring", "5"]) &&
    !validCall(["z", "ring", 5, "x"]),
  "validCall rejects junk ops, ids, reasons",
);
{
  const side = (id, voice = true) => ({ id, voice, s: {} });
  let T = 1_000_000;
  const A = side(1),
    B = side(2),
    C = side(3);
  let r = callOp("ring", A, B, T);
  ok(r.toA?.[1] === "ringing" && r.toB?.[1] === "ring" && r.toB?.[2] === 1, "ring: caller hears ringing, callee rings");
  ok(!callLinked(A, B, T), "a ringing call does not open signalling (only a live one)");
  ok(callOp("ring", C, B, T + 1).toA?.[3] === "busy", "callee already ringing: busy");
  ok(callOp("ring", A, C, T + 11_000).toA?.[3] === "busy", "caller already in a call: busy");
  ok(callOp("accept", C, A, T).toA?.[1] === "hangup" && !callLinked(A, C, T), "accept without a ring from that player: refused");
  r = callOp("accept", B, A, T + 2000);
  ok(
    r.toA?.[1] === "live" && r.toB?.[1] === "accept" && callLinked(A, B, T + 2000) && callLinked(B, A, T + 2000),
    "accept: both live, signalling linked both ways",
  );
  ok(!callLinked(A, C, T + 2000), "a live call links only its two players");
  ok(callLinked(A, B, T + 10 * CALL_RING_MS), "a live call does not expire");
  r = callOp("hangup", B, A, T + 60_000);
  ok(r.toB?.[1] === "hangup" && !A.s.call && !B.s.call && !callLinked(A, B, T + 60_000), "hangup ends it for both");
  T += 100_000;
  ok(callOp("ring", A, B, T).toA?.[1] === "ringing", "ring again later");
  ok(callOp("cancel", A, B, T + 500).toB?.[1] === "cancel" && !B.s.call, "caller cancels: callee stops ringing");
  ok(
    callOp("ring", A, C, T + 2000).toA?.[3] === "rate" && callOp("ring", A, C, T + CALL_RING_MIN_MS + 1).toA?.[1] === "ringing",
    "one ring per 10 s per caller",
  );
  r = callOp("decline", C, A, T + CALL_RING_MIN_MS + 500);
  ok(r.toB?.[1] === "decline" && !A.s.call && !C.s.call, "decline: both free");
  const T2 = T + CALL_RING_MIN_MS + 500;
  ok(callOp("ring", A, C, T2 + 15_000).toA?.[3] === "declined", "no re-ring of a callee within 30 s of their decline");
  ok(callOp("ring", A, C, T2 + CALL_REDIAL_MS + 1).toA?.[1] === "ringing", "after 30 s: may ring again");
  ok(callOp("decline", C, A, T2 + CALL_REDIAL_MS + 2, "u").toB?.[3] === "u", "decline u (DND / muted / phone shut): caller sees unavailable");
  T += 1_000_000;
  const D = side(4),
    E = side(5);
  callOp("ring", D, E, T);
  ok(!!activeCall(E.s, T + CALL_RING_MS - 1) && !activeCall(E.s, T + CALL_RING_MS + 1), "an unanswered ring expires after CALL_RING_MS");
  ok(callOp("accept", E, D, T + CALL_RING_MS + 1).toA?.[1] === "hangup" && !callLinked(D, E, T + CALL_RING_MS + 1), "accept after the ring expired: refused");
  const F = side(6, false);
  ok(callOp("ring", F, D, T + 100_000).toA?.[3] === "off", "caller with voice off: told to turn it on");
  const G = side(7);
  const rung = callOp("ring", G, F, T + 100_000);
  ok(rung.toA?.[1] === "ringing" && rung.toB?.[1] === "ring", "callee with voice off still rings, so the phone can offer to turn voice on");
  ok(callOp("accept", F, G, T + 101_000).toA?.[1] === "hangup", "accept while still announced as voice off: refused");
  callOp("hangup", G, F, T + 102_000);
  ok(
    callOp("ring", D, null, T + 200_000).toA?.[3] === "unavailable" && callOp("ring", D, D, T + 300_000).toA?.[3] === "unavailable",
    "not in the room / self: unavailable",
  );
}
{
  const side = (id, voice = true) => ({ id, voice, group: true, s: {} });
  const all = {};
  for (let i = 1; i <= 8; i++) all[i] = side(i);
  const find = (id) => all[id] ?? null;
  let T = 5_000_000;
  const live = () => {
    for (const k of Object.keys(all)) all[k].s = {};
    callOp("ring", all[1], all[2], T);
    callOp("accept", all[2], all[1], T + 1000);
  };
  live();
  ok(callOp("invite", all[3], all[4], T + 2000, "", find).toA?.[3] === "unavailable", "invite from outside a call: refused");
  all[8].group = false;
  ok(callOp("invite", all[1], all[8], T + 2500, "", find).toA?.[3] === "unavailable" && !all[8].s.call, "a client without group calls is never invited");
  all[8].group = true;
  let r = callOp("invite", all[1], all[3], (T += 3000), "", find);
  ok(r.toA?.[1] === "ringing" && r.toB?.[1] === "ring" && r.toB?.[3] === "g" && all[3].s.call?.g === 1, "invite: the friend rings as a group invitation");
  ok(!callLinked(all[1], all[3], T) && !callLinked(all[3], all[2], T), "a ringing invitation links nobody");
  ok(callOp("invite", all[1], all[4], T + 500, "", find).toA?.[3] === "rate", "invites are spaced out");
  ok(callOp("invite", all[2], all[3], T + 3000, "", find).toA?.[3] === "busy", "inviting someone already ringing: busy");
  ok(callOp("accept", all[3], all[2], T + 1, "", find).toA?.[1] === "hangup", "accept from somebody who did not invite you: refused");
  all[3].s.call = { peer: 1, st: "in", t: T, g: 1 };
  r = callOp("accept", all[3], all[1], T + 4000, "", find);
  ok(r.toA?.[1] === "live", "joining: the newcomer hears live");
  const joins = (r.also ?? []).map(([id, m]) => `${id}:${m[1]}:${m[2]}`).sort();
  ok(
    JSON.stringify(joins) === JSON.stringify(["1:join:3", "2:join:3", "3:join:2"]),
    `everyone is told about the newcomer, and the newcomer about the others (${joins})`,
  );
  const pairs = [
    [1, 2],
    [1, 3],
    [2, 3],
  ];
  ok(
    pairs.every(([x, y]) => callLinked(all[x], all[y], T + 5000) && callLinked(all[y], all[x], T + 5000)),
    "all three are linked pairwise",
  );
  ok(!callLinked(all[1], all[4], T + 5000), "a stranger stays unlinked");
  ok(callOp("ring", all[4], all[3], T + 6000).toA?.[3] === "busy", "a member cannot be rung");
  r = callOp("invite", all[3], all[4], T + 7000, "", find);
  ok(r.toB?.[2] === 3, "any member can invite");
  r = callOp("decline", all[4], all[3], T + 8000, "", find);
  ok(r.toB?.[1] === "decline" && !all[4].s.call && callLinked(all[1], all[3], T + 9000), "a declined invitation leaves the call alone");
  // the player on the call tile left just before this hang-up: it still gets the player out
  {
    const keep = JSON.stringify(all[3].s.call);
    r = callOp("hangup", all[3], all[8], T + 8500, "", find);
    ok(!all[3].s.call && (r.also ?? []).length >= 1, "hanging up while naming somebody who just left still leaves the call");
    all[3].s.call = JSON.parse(keep);
    for (const id of [1, 2]) all[id].s.call.grp = [...new Set([...(all[id].s.call.grp ?? []), 3])];
  }
  T += 20_000;
  for (let id = 4; id <= CALL_MAX; id++) {
    T += 3000;
    callOp("invite", all[1], all[id], T, "", find);
    ok(callOp("accept", all[id], all[1], T + 1, "", find).toA?.[1] === "live", `player ${id} joins`);
  }
  ok(callOthersCount(all[6]) === CALL_MAX - 1 && callOthersCount(all[1]) === CALL_MAX - 1, `a full call has ${CALL_MAX} players, all linked`);
  ok(callLinked(all[6], all[2], T + 10), "newest and oldest member are linked");
  r = callOp("invite", all[1], all[7], (T += 3000), "", find);
  ok(r.toA?.[3] === "full", "a full call takes nobody else");
  r = callOp("hangup", all[2], all[1], (T += 3000), "", find);
  const told = [r.toB, ...(r.also ?? []).map(([, m]) => m)].every((m) => m?.[1] === "hangup" && m?.[2] === 2);
  ok(
    told && !all[2].s.call && !callLinked(all[2], all[1], T) && callLinked(all[1], all[3], T) && callLinked(all[5], all[6], T),
    "one member leaves: the others stay linked",
  );
  ok(!all[1].s.call.grp?.includes(2) && all[1].s.call.peer !== 2, "the leaver is gone from everyone's list");
  callOp("invite", all[1], all[7], (T += 3000), "", find);
  ok(callOp("accept", all[7], all[1], T + 1, "", find).toA?.[1] === "live", "a freed place can be taken");
  r = dropCall(all[1], find, (T += 3000));
  ok((r.also ?? []).length === 5 && !all[1].s.call && callLinked(all[3], all[7], T), "the first caller drops: the rest keep talking");
  live();
  callOp("invite", all[1], all[3], (T += 100_000), "", find);
  callOp("accept", all[3], all[1], T + 1, "", find);
  callOp("hangup", all[3], all[1], (T += 5000), "", find);
  r = callOp("hangup", all[1], all[2], (T += 1000), "", find);
  ok(!all[1].s.call && !all[2].s.call, "when the last two part, the call is over");
}
{
  const side = (id) => ({ id, voice: true, group: true, s: {} });
  const all = {};
  for (let i = 1; i <= 6; i++) all[i] = side(i);
  const find = (id) => all[id] ?? null;
  let T = 9_000_000;
  const op = (name, a, b, word = "") => callOp(name, all[a], all[b], (T += 3000), word, find);
  const pair = (a, b) => (op("ring", a, b), op("accept", b, a));
  const add = (a, b) => (op("invite", a, b), op("accept", b, a));
  const halves = () => {
    for (const k of Object.keys(all)) all[k].s = {};
    pair(1, 2), pair(4, 5), add(4, 6);
  };
  const talksWith = (a, ...ids) => ids.every((id) => callLinked(all[a], all[id], T));
  halves();
  let r = op("invite", 1, 4);
  ok(r.toA?.[3] === "busy" && !r.toB && op("accept", 4, 1).toA?.[3] === "moved" && talksWith(4, 5, 6), "a friend added by hand is busy, and nobody is moved");
  r = op("invite", 4, 1, "u");
  ok(r.toA?.[3] === "busy" && !r.toB, "the half without the lowest number does not call the other one over");
  r = op("invite", 1, 5, "u");
  ok(r.toA?.[3] === "busy" && r.toB?.join() === "Z,knock,1" && talksWith(5, 4, 6), "the half with it knocks, and the call there goes on");
  r = op("accept", 5, 1);
  ok(r.toA?.join() === "Z,live,1" && talksWith(5, 1, 2) && !callLinked(all[5], all[4], T) && talksWith(4, 6), "the friend goes over, the others there talk on");
  const heard = (id) => r.also.filter(([to]) => to === id).map(([, m]) => m.slice(1).join(" "));
  ok(heard(4).join() === "hangup 5 moved" && heard(6).join() === "hangup 5 moved" && heard(2).join() === "join 5", "and each half hears of it");
  ok(
    [1, 2, 4, 6].every((id) => id === 1 || r.touched.includes(id)),
    "every changed call is saved",
  );
  op("invite", 1, 4, "u");
  op("hangup", 1, 2), op("hangup", 2, 5);
  ok(op("accept", 4, 1).toA?.[3] === "moved" && talksWith(4, 6), "a call that ended meanwhile takes nobody over");
  halves();
  op("invite", 1, 4, "u");
  T += CALL_RING_MS;
  ok(op("accept", 4, 1).toA?.[3] === "moved" && talksWith(4, 5, 6), "an old knock is not answered");
  halves();
  op("invite", 1, 4, "u");
  ok(op("invite", 1, 3).toA?.[1] === "ringing", "a knock does not hold up an invitation made by hand");
  ok(
    op("accept", 4, 2).toA?.[3] === "moved" && op("accept", 4, 1).toA?.[3] === "moved" && talksWith(4, 5, 6),
    "only the one who knocked is answered, and once",
  );
  halves();
  add(1, 3);
  op("invite", 1, 4, "u");
  for (const id of [7, 8]) (all[id] = side(id)), add(1, id);
  op("accept", 4, 1);
  ok(talksWith(4, 1, 2, 3, 7, 8), "the last free place is taken");
  halves();
  add(1, 3), add(1, 7);
  op("invite", 1, 4, "u");
  add(1, 8);
  op("invite", 1, 5, "u");
  op("accept", 4, 1);
  ok(op("accept", 5, 1).toA?.[3] === "moved" && talksWith(5, 6), "a call that filled up meanwhile takes nobody more, and the own half goes on");
  halves();
  op("invite", 1, 5, "u");
  op("hangup", 4, 5), op("hangup", 6, 5);
  ok(!all[5].s.call && op("accept", 5, 1).toA?.join() === "Z,live,1" && talksWith(5, 1, 2), "the friend is taken over also when their own half has just ended");
  halves();
  op("invite", 1, 3);
  delete all[1];
  callOp("accept", all[3], null, (T += 1000), "", find);
  ok(!all[3].s.call, "an answer to somebody who is gone leaves nobody busy");
}
function callOthersCount(side) {
  return side.s.call ? 1 + (side.s.call.grp?.length ?? 0) : 0;
}

{
  const twelve = Array.from({ length: 11 }, (_, i) => ({ id: i + 2, d: 1 + i * 0.5, same: true }));
  ok(
    voicePeerLimit("meetroom") === VOICE_MEET_PEERS &&
      VOICE_MEET_PEERS === 11 &&
      voicePeerLimit("") === VOICE_MAX_PEERS &&
      voicePeerLimit("bar") === VOICE_MAX_PEERS &&
      voicePeerLimit(undefined) === VOICE_MAX_PEERS,
    "peer limit: 11 in meetroom, 6 elsewhere",
  );
  ok(
    pickPeers(twelve, new Set(), voicePeerLimit("meetroom")).size === 11 && pickPeers(twelve, new Set(), voicePeerLimit("")).size === 6,
    "a full stand-up table: all 11 others connected in meetroom, the nearest 6 elsewhere",
  );
  ok(
    voiceReserveBytes("meetroom") === (voiceReserveBytes("") * 12) / 7 && voiceReserveBytes("") === VOICE_RESERVE_BYTES,
    "meetroom credentials reserve for 11 peers + a call (12/7 of the normal)",
  );
  ok(
    isMeetRoom("meetroom") &&
      isMeetRoom("meetroom-k6") &&
      !isMeetRoom("meetroomx") &&
      !isMeetRoom("bar") &&
      !isMeetRoom(null) &&
      voicePeerLimit("meetroom-k6") === VOICE_MEET_PEERS,
    "every meeting room (meetroom, meetroom-<hotel>) gets the stand-up peer limit",
  );
}

ok(meetMicLive(true, true, false, true), "in the room + option on + not muted: sending");
ok(!meetMicLive(false, true, false, true), "outside the room: not sending (push-to-talk again)");
ok(!meetMicLive(true, false, false, true), "option off (the default): not sending");
ok(!meetMicLive(true, true, true, true), "muted with T / TALK: not sending");
ok(!meetMicLive(true, true, false, false), "no microphone (refused): not sending");

{
  const T = Date.UTC(2026, 11, 6, 12);
  ok(
    budgetSource({ days: {} }, T) === "estimate" &&
      budgetSource({ days: {}, real: 1, realT: T - 1000 }, T) === "real" &&
      budgetSource({ days: {}, real: 1, realT: T - VOICE_REAL_FRESH_MS - 1 }, T) === "stale",
    "budgetSource: estimate / real (fresh) / stale",
  );
  const a = { days: {}, real: 5e9, realDay: 1e9, realT: T - 7 * 3600_000 };
  ok(reserveBudget(a, T, VOICE_RESERVE_BYTES, 700, 25), "stale for 7 h (was: fail closed): still granted");
  const b = { days: { [dayKey(T)]: 24.99e9 }, real: 5e9, realDay: 1e9, realT: T - 7 * 3600_000 };
  ok(!reserveBudget(b, T, VOICE_RESERVE_BYTES, 700, 25), "stale: the estimate says 24.99 GB today -> the day cap holds (max of the two)");
  const c = { days: {}, real: 699.99e9, realDay: 0, realT: T - 2 * 3600_000 };
  ok(!reserveBudget(c, T, VOICE_RESERVE_BYTES, 700, 25), "stale: the old real figure near 700 GB still holds (max of the two)");
  const d = { days: { [dayKey(T)]: 24.99e9 }, real: 5e9, realDay: 1e9, realT: T - 60_000 };
  ok(reserveBudget(d, T, VOICE_RESERVE_BYTES, 700, 25), "fresh real figure: it alone is the measure (the estimate's 24.99 GB is ignored)");
  const perDay40 = 40 * ((24 * 60) / 17);
  ok(
    VOICE_DUTY === 0.15 && Math.floor(25e9 / VOICE_RESERVE_BYTES) > 10 * ((24 * 60) / 17) && 25e9 / ((VOICE_RESERVE_BYTES * 40 * 60) / 17) > 9,
    `estimate sizing: ${(VOICE_RESERVE_BYTES / 1e6).toFixed(1)} MB / credential; 10 players all day fit in 25 GB, 40 nonstop last ${(25e9 / ((VOICE_RESERVE_BYTES * 40 * 60) / 17)).toFixed(1)} h (${Math.round(perDay40)} credentials/day at 40)`,
  );
  const e = { days: {} };
  let n = 0;
  const N = Math.ceil(((24 * 60) / 17) * 10);
  for (let i = 0; i < N; i++) if (reserveBudget(e, T, VOICE_RESERVE_BYTES, 700, 25)) n++;
  ok(n === N, `estimate only: 10 players' day of credentials all granted (${n})`);
}

{
  const c = (...a) => micChip(...a);
  ok(c(true, false, "open", false, true) === "open-live", "open mic, sending: live");
  ok(c(true, false, "open", false, false) === "open-quiet", "open mic, quiet: open");
  ok(c(true, false, "open", true, false) === "open-muted" && c(true, false, "open", true, true) === "open-muted", "open mic, muted: muted whatever else");
  ok(c(true, false, "ptt", true, true) === "live" && c(true, false, "ptt", true, false) === "idle", "push-to-talk ignores the open-mic mute");
  ok(c(false, false, "listen", true, false) === "listen" && c(false, true, "listen", false, true) === "listen", "listen only: listening");
  ok(c(true, true, "open", true, true) === "room-live" && c(true, true, "open", false, false) === "room-muted", "the meeting room's open mic comes first");
  ok(
    micChipText("open-live", false) === "Mic live · T mutes" &&
      micChipText("open-quiet", false) === "Mic open · T mutes" &&
      micChipText("open-muted", false) === "Mic muted · T",
    "desktop words for the open mic",
  );
  ok(
    micChipText("open-live", true) === "Mic live · tap mutes" &&
      micChipText("open-quiet", true) === "Mic open · tap mutes" &&
      micChipText("open-muted", true) === "Mic muted · tap",
    "touch words for the open mic",
  );
  ok(
    micChipText("room-live", false) === "Room mic live · T mutes" && micChipText("room-muted", true) === "Room mic muted · Talk",
    "the meeting room's words are unchanged",
  );
  ok(
    micChipText("idle", false) === "Mic · hold T" && micChipText("idle", true) === "Mic" && micChipText("live", true) === "Mic live",
    "push-to-talk words are unchanged",
  );
  ok(
    ["open-live", "open-quiet", "open-muted"].every(micChipToggles) && !["listen", "room-live", "room-muted", "live", "idle"].some(micChipToggles),
    "only the player's own open mic chip takes a click",
  );
  ok(talkPill(false, "open", true, false) === "mute" && talkPill(false, "open", true, true) === "unmute", "touch Talk with open mic: Mute / Unmute");
  ok(talkPill(false, "open", false, false) === "talk", "touch Talk with open mic before the microphone is open: Talk (asks for it)");
  ok(talkPill(true, "open", true, true) === "talk" && talkPill(false, "ptt", true, true) === "talk", "meeting room and push-to-talk: Talk");
}

{
  ok(meetMuteOnEntry("open", true), "open mic muted outside: the room mic starts muted (nothing leaves)");
  ok(!meetMuteOnEntry("open", false), "open mic live outside: the room mic starts live");
  ok(!meetMuteOnEntry("ptt", true) && !meetMuteOnEntry("listen", true), "push-to-talk: the room mic starts live as before, a stale open-mic mute is ignored");
  ok(openMuteOnLeave("open", true, false) && !openMuteOnLeave("open", false, true), "open mic: muted or unmuted in the room, the same outside");
  ok(openMuteOnLeave("ptt", false, true) && !openMuteOnLeave("ptt", true, false), "push-to-talk: leaving the room leaves the open-mic mute alone");
}

{
  ok(!callHearsMic(true, "open", false, false, false, true), "open mic muted outside: the call partner hears nothing");
  ok(callHearsMic(true, "open", false, false, false, false), "open mic live outside: the call partner hears it");
  ok(!callHearsMic(true, "open", false, true, true, true), "open mic muted, carried into the room with a call: the call partner hears nothing");
  ok(!callHearsMic(true, "open", false, true, true, false), "muted in the room (T there): the call partner hears nothing");
  ok(callHearsMic(true, "open", false, true, false, true), "unmuted in the room: the call partner hears it (the room mute decides indoors)");
  ok(
    callHearsMic(true, "ptt", false, false, false, true) && callHearsMic(true, "ptt", false, true, true, true),
    "push-to-talk: the call hears the mic as before, whatever the mutes",
  );
  ok(!callHearsMic(true, "open", true, false, false, false) && !callHearsMic(true, "ptt", true, false, false, false), "muted on the call: nothing");
  ok(
    !callHearsMic(true, "listen", false, false, false, false) && !callHearsMic(false, "open", false, false, false, false),
    "listen only or no microphone: nothing",
  );
}

{
  const full = [
    "v=0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level",
    "a=rtcp-fb:111 transport-cc",
    "m=video 9 UDP/TLS/RTP/SAVPF 96",
    "a=extmap:2 http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time",
    "a=rtpmap:96 VP8/90000",
    "a=rtcp-fb:96 goog-remb",
    "a=rtcp-fb:96 transport-cc",
    "a=rtcp-fb:96 ccm fir",
    "a=rtcp-fb:96 nack",
    "a=rtcp-fb:96 nack pli",
  ].join("\r\n");
  const out = shrinkVideoSdp(full).split("\r\n");
  ok(
    out.includes("a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level") && out.includes("a=rtcp-fb:111 transport-cc"),
    "screen share: audio section is left untouched",
  );
  ok(!out.some((l) => l.startsWith("a=extmap:2")), "screen share: video header extensions are dropped");
  ok(
    out.includes("a=rtcp-fb:96 nack") && out.includes("a=rtcp-fb:96 nack pli") && !out.some((l) => /goog-remb|ccm fir|96 transport-cc/.test(l)),
    "screen share: only nack and pli feedback stay on video",
  );
  ok(
    voiceReserveBytes("meetroom", true) - voiceReserveBytes("meetroom") === 247_500_000 && voiceReserveBytes("", true) === voiceReserveBytes(""),
    "screen share: a share-capable meetroom credential reserves 11 streams of 37.5 kB/s for 10 of its 20 minutes (247.5 MB more)",
  );
  ok(
    videoSendonly("v=0\r\nm=audio 9 X 111\r\na=sendrecv\r\nm=video 9 X 96\r\na=sendonly\r\n") &&
      !videoSendonly("v=0\r\nm=audio 9 X 111\r\na=sendonly\r\nm=video 9 X 96\r\na=recvonly\r\n"),
    "screen share: a remote offer is a rival only when its video section is sendonly",
  );
  ok(SCREEN_KBPS <= 400 && SCREEN_MAX_MS <= 15 * 60_000, "screen share: low rate and a time limit");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
