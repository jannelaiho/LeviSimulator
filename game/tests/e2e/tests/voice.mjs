// (voice) Proximity voice chat, privacy first. Two players in one browser (fake microphone):
//  - (voice2) everyone listens by default (no mic, no dialog); the first T press asks for the mic; nothing is
//    signalled (and no credentials asked) while the players are far apart;
//  - once they are close, an offer / answer crosses the wire and EVERY SDP sent or received is relay-only
//    (only `typ relay` candidates, raddr blanked, no address in c=): checked on the raw WebSocket traffic;
//  - every RTCPeerConnection is created with iceTransportPolicy "relay";
//  - the speaking mark over a name tag, from a simulated received level: not for a click, no flicker in a pause;
//  - open mic: T or a click on the chip mutes and unmutes it, and nothing is sent while muted;
//  - push-to-talk lights the "mic live" chip; with a TURN server the media path connects, B hears A and sees the mark;
//  - a muted player gets no connection and no audio element; voice off stops the microphone (track "ended")
//    and the server refuses signalling to that player.
// Media needs a TURN relay: the dev worker hands one out only when VOICE_DEV_TURN is set (a throwaway local TURN).
// Without it the server answers "unavailable": the test checks that path and SKIPs the rest.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, skip, skipFlagOff, until, sleep, watchErrors, checkNoErrors, boot, shot } from "../lib.mjs";

const browser = await chromium.launch({ args: [...GPU_ARGS, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const room = process.env.E2E_ROOM ? "" : `&room=voice-${Date.now() % 1e6}`;

// in every page: log voice traffic on the socket, every RTCPeerConnection config and every microphone stream
const spy = () => {
  window.__vlog = [];
  window.__pcConfigs = [];
  window.__mics = [];
  const VOICE = new Set(["a", "i", "d", "A", "I", "D"]);
  const tagOf = (s) => (typeof s === "string" && s.startsWith('["') ? s.slice(2, s.indexOf('"', 2)) : "");
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(...a) {
      super(...a);
      this.addEventListener("message", (e) => {
        if (VOICE.has(tagOf(e.data))) window.__vlog.push({ dir: "in", m: JSON.parse(e.data), t: Date.now() });
      });
    }
    send(d) {
      if (VOICE.has(tagOf(d))) window.__vlog.push({ dir: "out", m: JSON.parse(d), t: Date.now() });
      return super.send(d);
    }
  };
  const PC = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends PC {
    constructor(cfg, ...r) {
      window.__pcConfigs.push(JSON.parse(JSON.stringify(cfg ?? {})));
      super(cfg, ...r);
      const t0 = Date.now();
      window.__pcEvents ??= [];
      for (const ev of ["connectionstatechange", "iceconnectionstatechange", "icegatheringstatechange", "signalingstatechange"])
        this.addEventListener(ev, () =>
          window.__pcEvents.push(
            `${Date.now() - t0}ms ${ev.replace("statechange", "")}=${this.connectionState}/${this.iceConnectionState}/${this.iceGatheringState}/${this.signalingState}`,
          ),
        );
    }
    setConfiguration(cfg) {
      window.__pcConfigs.push(JSON.parse(JSON.stringify(cfg ?? {})));
      return super.setConfiguration(cfg);
    }
  };
  const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    const s = await gum(c);
    window.__mics.push(s);
    return s;
  };
};

async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: ["microphone"] });
  await ctx.addInitScript(spy);
  const page = watchErrors(await ctx.newPage());
  page.on("console", (m) => {
    if (/\[voice\] failed to load/.test(m.text())) page.errors.push(m.text());
  }); // a broken chunk is a failure, not a skip
  return boot(page, { online: true, query: `&lowgfx=1${room}` });
}

/** every SDP in signalling messages: relay candidates only, raddr blanked, no address in c= (same rules as src/voice/proto.ts sdpLeaks) */
const leakOf = (sdp) => {
  for (const l of String(sdp).split(/\r?\n/)) {
    if (/^a=candidate:/i.test(l)) {
      if (!/ typ relay( |$)/.test(l)) return l;
      const m = / raddr ([^\s]+)/.exec(l);
      if (m && m[1] !== "0.0.0.0") return l;
    }
    if (/^c=/.test(l) && l !== "c=IN IP4 0.0.0.0") return l;
    if (/\.local(\s|$)/.test(l)) return l;
  }
  return null;
};
const sigs = (P) =>
  P.evaluate(() =>
    window.__vlog
      .filter((e) => (e.dir === "out" && e.m[0] === "d") || (e.dir === "in" && e.m[0] === "D"))
      .map((e) => ({ dir: e.dir, kind: e.m[2], sdp: e.m[3] ?? "", t: e.t })),
  );

try {
  const [A, B] = await Promise.all([player(), player()]);
  const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
  check(seen[0] && seen[1], "A and B see each other in the room");
  // the lazy chunk is requested while the game boots, long before the HUD is up: when it is still missing a few
  // seconds later and did not fail to load, this build has VOICE_ENABLED off (src/flags.ts)
  const loaded = await Promise.all([A, B].map((P) => until(P, () => !!window.__leviVoice, null, 2000)));
  if (!loaded[0] && !loaded[1] && ![A, B].some((P) => P.errors.some((e) => /\[voice\] failed to load/.test(e))))
    await skipFlagOff(browser, "voice", " (no voice module loaded)");
  check(loaded[0] && loaded[1], "voice module loaded (lazy chunk)");
  const ids = { a: await A.evaluate(() => window.__leviNet.selfId), b: await B.evaluate(() => window.__leviNet.selfId) };

  // far apart: B 300 m east of A
  const sp = await A.evaluate(() => {
    const s = window.__levi.state.player;
    return { x: s.x, z: s.z };
  });
  await B.evaluate(({ x, z }) => window.__levi.commands.push({ type: "teleport", x: x + 300, z }), sp);
  // (voice2) default: in voice as a listener, no microphone, no dialog, no credentials
  const idle = await until(
    A,
    () =>
      window.__leviVoice.settings.on && window.__leviVoice.status === "on" && window.__mics.length === 0 && !document.querySelector(".vc-dlg") ? true : null,
    null,
    10000,
  );
  check(!!idle, "listener by default: voice on, no microphone, no dialog");
  const knows = await until(A, (b) => window.__leviVoice.voiceOn.has(b), ids.b, 10000);
  check(!!knows, "A learns that B has voice on");
  // A picks its voice peers from its own interpolated copy of B, which follows the teleport only after B's next
  // snapshot: until that copy is out of range, a T press would rightly ask for credentials
  const apart = await until(
    A,
    (b) => {
      const c = window.__leviNet.remotes.map.get(b)?.cur,
        p = window.__levi.state.player;
      return c && Math.hypot(c.x - p.x, c.z - p.z) > 50 ? Math.round(Math.hypot(c.x - p.x, c.z - p.z)) : null;
    },
    ids.b,
    15000,
  );
  check(!!apart, `A sees B far away before anyone speaks (${apart} m)`);
  // both try to speak once (T): the microphone is requested only now
  for (const P of [A, B]) {
    await P.keyboard.down("KeyT");
    await P.waitForTimeout(300);
    await P.keyboard.up("KeyT");
  }
  const on = await Promise.all([A, B].map((P) => until(P, () => window.__mics.length === 1 && window.__leviVoice.isTalker, null, 10000)));
  check(on[0] && on[1], "first T press: one microphone each (requested only now), both talkers");

  // open mic on A: T and a click on the chip mute and unmute it; muted, nothing is sent; the same microphone throughout.
  // A simulated level of A's own microphone stands in for speech (the fake device's short beeps barely pass the attack).
  // Without a relay there is no connection here, so "sent" is the sender loop's own decision for a nearby player and
  // for a call partner (wouldSend), the one it applies to every connection with replaceTrack
  await A.evaluate(() => window.__leviVoice.setMode("open"));
  const chipIs = (want) => until(A, (w) => (document.querySelector(".vc-chip.show span")?.textContent === w ? true : null), want, 3000);
  await A.evaluate(() => window.__leviVoice.simulateMicLevel(0));
  check(!!(await chipIs("Mic open · T mutes")), "open mic, quiet: the chip says Mic open · T mutes");
  const quietSend = await A.evaluate(() => ({ near: window.__leviVoice.wouldSend(false), call: window.__leviVoice.wouldSend(true) }));
  check(!quietSend.near && quietSend.call, "open mic, quiet: the sender gives nothing to a nearby player, the open mic to a call partner");
  await A.evaluate(() => window.__leviVoice.simulateMicLevel(0.05));
  const openSent = await until(
    A,
    () => (window.__leviVoice.transmitting && window.__leviVoice.wouldSend(false) && document.querySelector(".vc-chip.live") ? true : null),
    null,
    3000,
  );
  check(
    !!openSent && !!(await chipIs("Mic live · T mutes")),
    "open mic, speaking: the sender gives the mic to a nearby player, the chip says Mic live · T mutes",
  );
  await A.keyboard.down("KeyT");
  await A.keyboard.down("KeyT"); // a key repeat must not toggle again
  await A.keyboard.up("KeyT");
  const muted = await until(
    A,
    () => {
      const c = document.querySelector(".vc-chip.show.muted");
      return c?.querySelector("span").textContent === "Mic muted · T" && c.getAttribute("aria-pressed") === "true" && window.__leviVoice.openMuted
        ? true
        : null;
    },
    null,
    2000,
  );
  check(!!muted, "open mic: T (with a key repeat) mutes it once: the chip says Mic muted · T");
  const silentMuted = await A.evaluate(async () => {
    const v = window.__leviVoice;
    let sent = 0;
    const end = performance.now() + 1500;
    while (performance.now() < end) {
      await new Promise((r) => requestAnimationFrame(r));
      if (v.wouldSend(false) || v.wouldSend(true) || v.transmitting || document.querySelector(".vc-chip.live")) sent++;
    }
    return { sent, mics: window.__mics.length, live: window.__mics[0].getTracks().every((t) => t.readyState === "live") };
  });
  check(
    silentMuted.sent === 0,
    `open mic muted, 1.5 s of speech: the sender gives nothing to a nearby player or a call partner, the chip never goes live (${silentMuted.sent} frames)`,
  );
  check(silentMuted.mics === 1 && silentMuted.live, "open mic muted: the microphone stays open (no new prompt)");
  await shot(A, "open-mic-muted");
  const focusBefore = await A.evaluate(() => document.activeElement?.tagName);
  await A.click(".vc-chip");
  const unmuted = await until(A, () => (!window.__leviVoice.openMuted && window.__leviVoice.wouldSend(false) ? true : null), null, 2000);
  check(
    !!unmuted && !!(await chipIs("Mic live · T mutes")),
    "open mic: a click on the chip unmutes it, and the sender gives the speech to a nearby player again",
  );
  const afterClick = await A.evaluate(() => ({ focus: document.activeElement?.tagName, lock: !!document.pointerLockElement }));
  check(afterClick.focus === focusBefore && !afterClick.lock, `the chip click takes neither focus nor the pointer (${afterClick.focus})`);
  await A.click(".vc-chip");
  const clickMuted = await until(A, () => (window.__leviVoice.openMuted && document.querySelector(".vc-chip.muted") ? true : null), null, 2000);
  check(!!clickMuted, "open mic: a click on the chip mutes it");
  await A.keyboard.press("KeyT");
  const tUnmuted = await until(A, () => (!window.__leviVoice.openMuted && !document.querySelector(".vc-chip.muted") ? true : null), null, 2000);
  check(!!tUnmuted, "open mic: T unmutes it");
  await A.evaluate(() => {
    window.__leviVoice.simulateMicLevel(null);
    return window.__leviVoice.setMode("ptt");
  });
  const pttBack = await until(A, () => (document.querySelector(".vc-chip.show span")?.textContent === "Mic · hold T" ? true : null), null, 2000);
  check(!!pttBack, "back to push-to-talk: the chip says Mic · hold T");

  // far: no signalling at all
  await sleep(3000);
  const farSig = [...(await sigs(A)), ...(await sigs(B))].filter((s) => s.kind === "o" || s.kind === "a");
  check(
    farSig.length === 0 && !(await A.evaluate(() => window.__vlog.some((e) => e.dir === "out" && e.m[0] === "i"))),
    `300 m apart: no offer / answer, no credentials requested (${farSig.length})`,
  );

  // near: B walks up to 8 m
  await B.evaluate(({ x, z }) => window.__levi.commands.push({ type: "teleport", x: x + 8, z }), sp);

  // the speaking mark over A's name tag on B's screen, driven by a simulated received level (no relay needed):
  // a click does not show it, speech with a short pause shows it once, and it goes after A stops
  const mark = await B.evaluate(async (a) => {
    const v = window.__leviVoice;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const wait = async (ms, seen) => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        await frame();
        seen.push(v.icons.state(a));
      }
    };
    const click = [];
    v.simulateLevel(a, 0.3);
    await new Promise((r) => setTimeout(r, 30));
    v.simulateLevel(a, 0);
    await wait(600, click);
    const talk = [];
    v.simulateLevel(a, 0.05);
    await wait(700, talk);
    v.simulateLevel(a, 0);
    await wait(200, talk);
    v.simulateLevel(a, 0.05);
    await wait(700, talk);
    v.simulateLevel(a, 0);
    const after = [];
    await wait(2000, after);
    v.simulateLevel(a, null);
    const first = talk.findIndex((s) => s.speaking);
    let flips = 0;
    for (let i = first + 1; i < talk.length; i++) if (talk[i].speaking !== talk[i - 1].speaking) flips++;
    return {
      click: click.some((s) => s.speaking || s.shown),
      shown: talk.some((s) => s.shown && s.onTag && s.opacity > 0.9),
      // the disc's height on screen as a share of the window: at least the 5 % floor
      size: Math.max(...talk.map((s) => s.px)) / innerHeight,
      flips,
      gone: !after.at(-1).shown && !after.at(-1).speaking,
    };
  }, ids.a);
  check(!mark.click, "speaking mark: a 30 ms click does not show it");
  check(mark.shown && mark.flips === 0, `speaking mark: shows on A's name tag and holds through a 200 ms pause (${mark.flips} flickers)`);
  check(mark.gone, "speaking mark: gone after A stops");
  check(mark.size >= 0.049, `speaking mark: large enough to notice (${(mark.size * 100).toFixed(1)} % of the window height)`);
  await shot(B, "speaking-mark-gone");
  // credentials (only requested once there is someone to connect to)
  const cred = await until(A, () => window.__vlog.find((e) => e.dir === "in" && e.m[0] === "I")?.m ?? null, null, 15000);
  check(!!cred, `the server answers the credential request (${JSON.stringify(cred)?.slice(0, 120)})`);
  if (cred && cred[1] !== 1) {
    check(cred[2] === "unavailable", `no TURN configured: voice reports "${cred[2]}" cleanly`);
    const st = await until(A, () => window.__leviVoice.status === "unavailable", null, 5000);
    check(!!st, "status unavailable; the game goes on");
    await A.evaluate(() => window.__leviVoice.disable());
    checkNoErrors("A", A);
    checkNoErrors("B", B);
    await skip(browser, "no TURN relay on this server (set VOICE_DEV_TURN for a local one): signalling / media not tested");
  }
  check(Array.isArray(cred?.[2]) && cred[2].every((s) => s.urls.every((u) => /^turns?:/.test(u))), "credentials carry TURN urls only (no STUN)");
  const got = await until(
    A,
    () =>
      window.__vlog.some(
        (e) =>
          (e.dir === "out" && e.m[0] === "d" && (e.m[2] === "o" || e.m[2] === "a")) || (e.dir === "in" && e.m[0] === "D" && (e.m[2] === "o" || e.m[2] === "a")),
      ),
    null,
    20000,
  );
  check(!!got, "8 m apart: offer / answer exchanged");
  const diag = async (P, n) =>
    console.log(
      `  ${n}:`,
      JSON.stringify(
        await P.evaluate(() => ({
          status: window.__leviVoice.status,
          roster: window.__leviVoice.roster(),
          peers: [...window.__leviVoice.peers.keys()],
          me: [window.__levi.state.player.x, window.__levi.state.player.z].map(Math.round),
          log: window.__vlog.map((e) => `${e.dir}:${e.m[0]}${e.m[0] === "d" || e.m[0] === "D" ? e.m[2] : ""}`).join(" "),
          pc: (window.__pcEvents ?? []).slice(-12),
        })),
      ),
    );
  if (!got) await Promise.all([diag(A, "A"), diag(B, "B")]);
  const conn = await Promise.all([A, B].map((P, i) => until(P, (o) => !!window.__leviVoice.peers.get(o)?.connected, i ? ids.a : ids.b, 25000)));
  check(conn[0] && conn[1], "the relay-only media connection comes up on both sides (local TURN)");
  if (!(conn[0] && conn[1])) await Promise.all([diag(A, "A"), diag(B, "B")]);

  // connected but nobody holds push-to-talk: nothing is sent, B hears nothing
  await sleep(1500);
  const silent = await B.evaluate((a) => {
    const p = window.__leviVoice.peers.get(a);
    return !!p && performance.now() - p.speaking > 1000;
  }, ids.a);
  check(silent, "connected, push-to-talk not held: B hears nothing from A's (live, beeping) fake microphone");
  // PTT: the chip lights up, B hears A
  await A.keyboard.down("KeyT");
  const live = await until(A, () => document.querySelector(".vc-chip.show.live") !== null && window.__leviVoice.transmitting, null, 3000);
  check(!!live, "holding T = mic live chip on");
  await shot(A, "mic-live");
  const heard = await until(
    B,
    (a) => {
      const p = window.__leviVoice.peers.get(a);
      return !!p && performance.now() - p.speaking < 500;
    },
    ids.a,
    8000,
  );
  check(!!heard, "B hears A's (fake) microphone while A holds push-to-talk");
  const marked = await until(B, (a) => window.__leviVoice.icons.state(a).shown, ids.a, 3000);
  check(!!marked, "B sees the speaking mark over A's name tag while A's voice reaches B");
  await A.keyboard.up("KeyT");
  const quiet = await until(A, () => !window.__leviVoice.transmitting && !document.querySelector(".vc-chip.live"), null, 3000);
  check(!!quiet, "released: chip back to idle");
  const unmarked = await until(B, (a) => !window.__leviVoice.icons.state(a).shown, ids.a, 3000);
  check(!!unmarked, "released: the speaking mark over A goes");

  // privacy: every SDP that crossed the wire, both directions, both players
  const all = [...(await sigs(A)), ...(await sigs(B))].filter((s) => s.kind === "o" || s.kind === "a");
  const leaks = all.map((s) => leakOf(s.sdp)).filter(Boolean);
  const relayN = all.map((s) => (s.sdp.match(/^a=candidate:.* typ relay/gm) ?? []).length);
  check(all.length >= 4 && leaks.length === 0, `${all.length} SDPs on the wire, none with a host / srflx / mDNS candidate or address (${leaks[0] ?? "clean"})`);
  check(
    relayN.every((n) => n > 0),
    `every SDP carries relay candidates (${relayN.join(",")})`,
  );
  const sentTrickle = await Promise.all(
    [A, B].map((P) => P.evaluate(() => window.__vlog.filter((e) => e.dir === "out" && e.m[0] === "d" && !["o", "a", "b", "r"].includes(e.m[2])).length)),
  );
  check(sentTrickle[0] + sentTrickle[1] === 0, "no separate candidate messages (no trickle ICE)");
  const cfgs = [...(await A.evaluate(() => window.__pcConfigs)), ...(await B.evaluate(() => window.__pcConfigs))];
  check(cfgs.length > 0 && cfgs.every((c) => c.iceTransportPolicy === "relay"), `every RTCPeerConnection config is relay-only (${cfgs.length})`);
  const stats = await A.evaluate(async (b) => {
    const p = window.__leviVoice.peers.get(b);
    const out = [];
    if (!p) return out;
    (await p.pc.getStats()).forEach((r) => {
      if (r.type === "local-candidate" || r.type === "remote-candidate") out.push(r.candidateType);
    });
    return out;
  }, ids.b);
  check(stats.length > 0 && stats.every((t) => t === "relay"), `A's ICE agent only knows relay candidates (${[...new Set(stats)].join(",")})`);

  // mute: B mutes A -> connection closed, no audio element, no new offers
  await B.evaluate((a) => window.__leviVoice.setMuted(a, true), ids.a);
  const gone = await until(B, (a) => !window.__leviVoice.peers.has(a) && document.querySelectorAll("audio.vc-remote").length === 0, ids.a, 5000);
  check(!!gone, "B muted A: connection closed, no audio element left");
  const n0 = (await sigs(B)).filter((s) => s.kind === "o" || s.kind === "a").length;
  await sleep(4000);
  const n1 = (await sigs(B)).filter((s) => s.kind === "o" || s.kind === "a").length;
  const stillGone = await B.evaluate((a) => !window.__leviVoice.peers.has(a) && document.querySelectorAll("audio.vc-remote").length === 0, ids.a);
  check(n1 === n0 && stillGone, `muted stays muted: no offer / answer accepted, nothing playing (${n0} -> ${n1})`);
  const saved = await B.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("levi.voice.mutes.") && localStorage.getItem(k).length > 2));
  check(saved, "the mute is saved for B's character");
  await B.evaluate((a) => window.__leviVoice.setMuted(a, false), ids.a);

  // voice off on A (settings checkbox): mic released, peers closed, server refuses signalling to A
  await A.click(".snd-btn");
  await A.click(".vc-set [data-vc=on]");
  await A.click(".snd-btn");
  const off = await until(
    A,
    () =>
      !window.__leviVoice.settings.on &&
      window.__leviVoice.peers.size === 0 &&
      window.__mics.every((s) => s.getTracks().every((t) => t.readyState === "ended")),
    null,
    5000,
  );
  check(!!off, 'voice off: every connection closed, microphone track readyState "ended"');
  const chipOff = await A.evaluate(() => !document.querySelector(".vc-chip.show"));
  check(chipOff, "voice off: no mic chip");
  const bKnows = await until(B, (a) => !window.__leviVoice.voiceOn.has(a), ids.a, 5000);
  check(!!bKnows, "B is told A's voice is off");
  const before = await A.evaluate(() => window.__vlog.filter((e) => e.dir === "in" && e.m[0] === "D").length);
  const lastSdp = (await sigs(B)).filter((s) => s.kind === "o" || s.kind === "a").at(-1)?.sdp;
  await B.evaluate(
    ({ a, sdp }) => {
      window.__leviNet.client.send(["d", a, "o", sdp]);
      window.__leviNet.client.send(["d", a, "r"]);
    },
    { a: ids.a, sdp: lastSdp },
  );
  await sleep(2500);
  const after = await A.evaluate(() => window.__vlog.filter((e) => e.dir === "in" && e.m[0] === "D").length);
  check(after === before, `a player with voice off receives no signalling at all (${before} -> ${after})`);

  checkNoErrors("A", A);
  checkNoErrors("B", B);
} catch (e) {
  await exception(e);
}
await finish(browser);
