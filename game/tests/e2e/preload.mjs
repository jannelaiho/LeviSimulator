// Suite preload (node --import ./preload.mjs): applied to every test without touching the test's own code.
//  1. room:     every page.goto() gets &room=$E2E_ROOM so parallel tests never share a multiplayer room.
//  2. goto:     waits for "commit" (not "load") with a 90 s budget. Every test waits for ".title.show" right
//               after, and under parallel load the load event alone can take > 30 s.
//  3. low gfx:  logic tests (E2E_GFX=low) get &lowgfx=1 and redraw on every 3rd vsync (20 fps). The sim keeps
//               its fixed tick (up to 8 steps a frame); only the redraws are fewer. Visual tests are untouched.
//  4. audio:    Chromium runs with --mute-audio (the AudioContext still runs, nothing reaches the speakers).
//               E2E_AUDIO=null adds --disable-audio-output: no audio device is opened at all (a CI runner has
//               none); Web Audio then runs on Chromium's null sink.
//  5. timing:   every console.log line is prefixed with the seconds since the test started.
//  6. watchdog: a test that hangs prints "FAIL watchdog" and exits 124 after $E2E_TEST_TIMEOUT s (default 300).
//  E2E_SLOW multiplies the goto budget and the watchdog (and every poll timeout, see lib.mjs).
import { chromium, webkit } from "playwright";
const room = process.env.E2E_ROOM;
const LOW = process.env.E2E_GFX === "low";
const SLOW = Number(process.env.E2E_SLOW ?? 1);
const AUDIO_ARGS = process.env.E2E_AUDIO === "null" ? ["--mute-audio", "--disable-audio-output"] : ["--mute-audio"];
// software rendering (E2E_RENDER=software, the default off macOS): every Chromium page gets a device pixel ratio
// of E2E_SCALE (default 0.5). The layout stays the same, the canvas has a quarter of the pixels to shade.
const SOFTWARE = (process.env.E2E_RENDER ?? (process.platform === "darwin" ? "gpu" : "software")) === "software";
const SCALE = SOFTWARE ? Number(process.env.E2E_SCALE ?? 0.5) : 0;
const scaled = (isChromium, x) => (isChromium && SCALE > 0 ? [{ ...(x[0] ?? {}), deviceScaleFactor: SCALE }, ...x.slice(1)] : x);
const FRAME_SKIP = Number(process.env.E2E_FRAME_SKIP ?? 3); // low gfx: run rAF callbacks on every Nth vsync (1 = off)

/** In-page: requestAnimationFrame callbacks fire on every `skip`-th vsync (ids stay cancellable). */
const capFrames = (skip) => {
  const raf = window.requestAnimationFrame.bind(window),
    caf = window.cancelAnimationFrame.bind(window);
  let seq = 0;
  const live = new Map();
  window.requestAnimationFrame = (cb) => {
    const id = ++seq;
    let n = 0;
    const tick = (t) => {
      if (!live.has(id)) return;
      if (++n >= skip) {
        live.delete(id);
        cb(t);
      } else live.set(id, raf(tick));
    };
    live.set(id, raf(tick));
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    const r = live.get(id);
    if (r !== undefined) {
      live.delete(id);
      caf(r);
    }
  };
};

if (room) {
  const wrapPage = async (p) => {
    if (p.__e2eWrapped) return p; // browser.newPage() goes through newContext().newPage(): wrap once
    p.__e2eWrapped = true;
    if (LOW && FRAME_SKIP > 1) await p.addInitScript(capFrames, FRAME_SKIP);
    const go = p.goto.bind(p);
    p.goto = (url, opts) => {
      try {
        const u = new URL(url);
        if (!u.searchParams.has("room")) u.searchParams.set("room", room);
        if (LOW && !u.searchParams.has("lowgfx")) u.searchParams.set("lowgfx", "1");
        url = u.toString();
      } catch {}
      return go(url, { waitUntil: "commit", timeout: 90000 * SLOW, ...opts });
    };
    return p;
  };
  const wrapCtx = (c) => {
    const np = c.newPage.bind(c);
    c.newPage = async (...a) => wrapPage(await np(...a));
    return c;
  };
  for (const [type, isChromium] of [
    [chromium, true],
    [webkit, false],
  ]) {
    const launch = type.launch.bind(type);
    type.launch = async (opts = {}, ...rest) => {
      const b = await launch(isChromium ? { ...opts, args: [...(opts.args ?? []), ...AUDIO_ARGS] } : opts, ...rest);
      const nc = b.newContext.bind(b);
      b.newContext = async (...x) => wrapCtx(await nc(...scaled(isChromium, x)));
      const np = b.newPage.bind(b);
      b.newPage = async (...x) => wrapPage(await np(...scaled(isChromium, x)));
      return b;
    };
  }
}
const T0 = Date.now();
const log0 = console.log.bind(console);
console.log = (...a) => log0(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
const LIMIT = Number(process.env.E2E_TEST_TIMEOUT ?? 300) * SLOW;
setTimeout(() => {
  console.log(`FAIL watchdog: test still running after ${LIMIT} s`);
  process.exit(124);
}, LIMIT * 1000).unref();
