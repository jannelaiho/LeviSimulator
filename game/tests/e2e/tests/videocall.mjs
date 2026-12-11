// Video on phone calls (src/voice/video.ts, calls.ts). Two players in one browser:
//  - A calls B, B answers: both phones go away so both can move, and a call tile shows the other player
//  - the tile's picture is the other player drawn from their selfie camera, and it changes as they move
//  - A walks while on the call; P brings the full call screen with the bigger picture; Backspace hangs up
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, watchErrors, checkNoErrors, boot, shot, skipFlagOff } from "../lib.mjs";

const browser = await chromium.launch({ args: [...GPU_ARGS, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const room = process.env.E2E_ROOM ? "" : `&room=vcall-${Date.now() % 1e6}`;

async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: ["microphone"] });
  const page = watchErrors(await ctx.newPage());
  return boot(page, { online: true, query: `&lowgfx=1${room}` });
}

// how much the picture in a call canvas varies (0 = flat colour) and its luminance on a coarse grid
const picture = (P, sel) =>
  P.evaluate((s) => {
    const c = document.querySelector(s);
    if (!c) return null;
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let sum = 0,
      sq = 0;
    const n = d.length / 4;
    const grid = [];
    for (let i = 0; i < d.length; i += 4) {
      const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      sum += l;
      sq += l * l;
      const px = (i / 4) % c.width,
        py = Math.floor(i / 4 / c.width);
      if (px % 6 === 0 && py % 6 === 0) grid.push(l);
    }
    const mean = sum / n;
    return { spread: Math.sqrt(Math.max(0, sq / n - mean * mean)), grid };
  }, sel);

try {
  const [A, B] = await Promise.all([player(), player()]);
  const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
  check(seen[0] && seen[1], "A and B see each other in the room");
  const loaded = await Promise.all([A, B].map((P) => until(P, () => !!window.__leviVoice?.settings.on, null, 10000)));
  check(loaded[0] && loaded[1], "voice is on for both (listening by default)");
  if (!(await A.evaluate(() => window.__leviVoice.calls.hasVideo))) await skipFlagOff(browser, "video_calls");
  const ids = { a: await A.evaluate(() => window.__leviNet.selfId), b: await B.evaluate(() => window.__leviNet.selfId) };
  const sp = await A.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
  // far beyond drawing range (2500 m), so A's game poses B only because of the call
  const far = { x: sp.x > 0 ? -2400 : 2400, z: sp.z > 0 ? -2400 : 2400 };
  await B.evaluate((t) => window.__levi.commands.push({ type: "teleport", ...t, yaw: 0 }), far);
  const apart = await until(
    A,
    ({ b }) => {
      const c = window.__leviNet.remotes.map.get(b)?.cur,
        p = window.__levi.state.player;
      return c && Math.hypot(c.x - p.x, c.z - p.z) > 2600 ? Math.round(Math.hypot(c.x - p.x, c.z - p.z)) : null;
    },
    { b: ids.b },
    20000,
  );
  check(!!apart, `B is ${apart} m from A, past drawing range`);
  await until(B, (b) => window.__leviVoice.voiceOn.has(b), ids.a, 10000);

  await A.evaluate((b) => window.__leviVoice.calls.dial(b), ids.b);
  const rings = await until(B, () => (window.__leviVoice.calls.st === "in" ? true : null), null, 10000);
  check(!!rings, "B's phone rings");
  await B.evaluate(() => window.__leviVoice.calls.answer());
  const live = await Promise.all([A, B].map((P) => until(P, () => (window.__leviVoice.calls.st === "live" ? true : null), null, 10000)));
  check(live[0] && live[1], "the call is live on both sides");

  const away = await Promise.all(
    [A, B].map((P) => until(P, () => (!window.__levi.phone.isOpen && document.querySelector(".vc-pip.show") ? true : null), null, 5000)),
  );
  check(away[0] && away[1], "both phones went away and the call tile shows instead");

  const pics = await Promise.all(
    [A, B].map((P) =>
      until(
        P,
        () => {
          const c = document.querySelector(".vc-pip.show canvas");
          if (!c) return null;
          const d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data;
          return d[3] > 0 ? true : null;
        },
        null,
        15000,
      ),
    ),
  );
  check(pics[0] && pics[1], "a picture arrives in both call tiles");
  const p1 = await picture(A, ".vc-pip canvas");
  check(!!p1 && p1.spread > 6, `A's tile shows a picture, not a flat colour (spread ${p1?.spread.toFixed(1)})`);
  await shot(A, "tile");

  // B moves far away and A still sees them: A's game poses B for the picture although B is past drawing range
  const heldMatches = (b) => {
    const r = window.__leviNet.remotes.map.get(b);
    return r?.keepPosed && r.cur && Math.hypot(r.held.x - r.cur.x, r.held.z - r.cur.z) < 2 ? Math.round(r.cur.x) : null;
  };
  const at1 = await until(A, heldMatches, ids.b, 10000);
  check(at1 !== null, "A poses B for the call picture although B is 2.6 km+ away");
  const far2 = { x: far.x > 0 ? far.x - 300 : far.x + 300, z: far.z };
  await B.evaluate((t) => window.__levi.commands.push({ type: "teleport", ...t, yaw: 1 }), far2);
  const at2 = await until(
    A,
    ({ b, x0 }) => {
      const r = window.__leviNet.remotes.map.get(b);
      const x = r?.keepPosed && r.cur && Math.hypot(r.held.x - r.cur.x, r.held.z - r.cur.z) < 2 ? Math.round(r.cur.x) : null;
      return x !== null && Math.abs(x - x0) > 150 ? x : null;
    },
    { b: ids.b, x0: far.x },
    15000,
  );
  check(at2 !== null, `the posed B follows them to their new place (x ${at1} -> ${at2})`);
  const framesBefore = await A.evaluate(() => window.__leviVoice.calls.videoFrames);
  await A.waitForTimeout(2500);
  const framesAfter = await A.evaluate(() => window.__leviVoice.calls.videoFrames);
  check(framesAfter - framesBefore >= 3, `new pictures keep being drawn (${framesAfter - framesBefore} in 2.5 s)`);

  // A walks while on the call
  const a0 = await A.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
  await A.keyboard.down("KeyW");
  await A.waitForTimeout(2000);
  await A.keyboard.up("KeyW");
  const a1 = await A.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z, live: window.__leviVoice.calls.st }));
  const moved = Math.hypot(a1.x - a0.x, a1.z - a0.z);
  check(moved > 1 && a1.live === "live", `A walks ${moved.toFixed(1)} m while the call goes on`);

  // P: the call screen, with the bigger picture
  await A.keyboard.press("KeyP");
  const screen = await until(
    A,
    () => (window.__levi.phone.isOpen && document.querySelector(".vc-call.vid.show") && !document.querySelector(".vc-pip.show") ? true : null),
    null,
    5000,
  );
  check(!!screen, "P opens the call screen and the tile steps aside");
  await A.waitForTimeout(800);
  const p3 = await picture(A, ".vc-call .vc-vid");
  check(!!p3 && p3.spread > 6, `the call screen shows the picture (spread ${p3?.spread.toFixed(1)})`);
  await shot(A, "call-screen");

  await A.keyboard.press("Backspace");
  const ended = await Promise.all([A, B].map((P) => until(P, () => (window.__leviVoice.calls.st === "idle" ? true : null), null, 8000)));
  check(ended[0] && ended[1], "Backspace hangs up on both sides");
  const gone = await until(B, () => (!document.querySelector(".vc-pip.show") ? true : null), null, 3000);
  check(!!gone, "the call tile goes when the call ends");
  const posed = await B.evaluate((a) => window.__leviNet.remotes.map.get(a)?.keepPosed, ids.a);
  check(posed === false, "the other player is no longer posed out of sight once the call is over");

  checkNoErrors("A", A);
  checkNoErrors("B", B);
} catch (e) {
  await exception(e);
}
await finish(browser);
