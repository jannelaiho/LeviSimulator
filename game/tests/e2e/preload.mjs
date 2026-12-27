// Suite preload (node --import ./preload.mjs): every page.goto() gets &room=$E2E_ROOM; every console.log line is prefixed with seconds since start.
import { chromium, firefox, webkit } from "playwright";
import { holdDraws } from "./helpers/holdDraws.mjs";
import { guardWrites, isLocal } from "./helpers/liveGuard.mjs";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
const room = process.env.E2E_ROOM;
const LOW = process.env.E2E_GFX === "low";
const SLOW = Number(process.env.E2E_SLOW ?? 1);
const AUDIO_ARGS = process.env.E2E_AUDIO === "null" ? ["--mute-audio", "--disable-audio-output"] : ["--mute-audio"];
const SOFTWARE = (process.env.E2E_RENDER ?? (process.platform === "darwin" ? "gpu" : "software")) === "software";
const SCALE = SOFTWARE ? Number(process.env.E2E_SCALE ?? 0.5) : 0;
const scaled = (drawnInSoftware, x) => (drawnInSoftware && SCALE > 0 ? [{ ...(x[0] ?? {}), deviceScaleFactor: SCALE }, ...x.slice(1)] : x);
// Software WebGL spends ~90% of a frame drawing: a logic test draws only frames it asks for (helpers/holdDraws.mjs). E2E_DRAW=all draws every frame.
const DRAW_LESS = LOW && SOFTWARE && process.env.E2E_DRAW !== "all";
const FRAME_SKIP = Number(process.env.E2E_FRAME_SKIP ?? (DRAW_LESS ? 1 : 3));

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

// Software raster repaints blurred shadows on every HUD change (8-14 of 60 ticks a second on 4 cores); shot() switches this sheet off for its frame.
const noShadows = () => {
  document.addEventListener("DOMContentLoaded", () => {
    const s = document.createElement("style");
    s.id = "e2e-no-shadows";
    s.textContent = "*,*::before,*::after{box-shadow:none!important;text-shadow:none!important}";
    document.head.append(s);
  });
};

// before the wrappers below, which bind the browser's own newContext and newPage
if (process.env.E2E_BASE && !isLocal(process.env.E2E_BASE)) {
  const guards = [];
  for (const type of [chromium, firefox, webkit]) {
    const launch = type.launch.bind(type);
    type.launch = async (...x) => {
      const browser = await launch(...x);
      guards.push(guardWrites(browser));
      return browser;
    };
  }
  process.on("exit", () => {
    for (const guard of guards) {
      const line = guard.take();
      if (line) console.log(line);
    }
  });
}

if (room) {
  const wrapPage = async (p, drawnInSoftware) => {
    if (p.__e2eWrapped) return p;
    p.__e2eWrapped = true;
    if (LOW && FRAME_SKIP > 1) await p.addInitScript(capFrames, FRAME_SKIP);
    // not WebKit: it plays in real time as it is
    if (DRAW_LESS && drawnInSoftware) {
      await p.addInitScript(holdDraws);
      await p.addInitScript(noShadows);
    }
    // a test of the browser's own lock sets E2E_POINTER_LOCK=real
    if (SOFTWARE && drawnInSoftware && process.env.E2E_POINTER_LOCK !== "real") await p.addInitScript(fakePointerLock);
    // software WebGL can keep the page busy past Playwright's 30 s for a click (the character screen still draws)
    if (SOFTWARE) p.setDefaultTimeout(120000 * SLOW);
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
  const wrapCtx = (c, drawnInSoftware) => {
    const np = c.newPage.bind(c);
    c.newPage = async (...a) => wrapPage(await np(...a), drawnInSoftware);
    return c;
  };
  for (const [type, drawnInSoftware] of [
    [chromium, true],
    [firefox, true],
    [webkit, false],
  ]) {
    const launch = type.launch.bind(type);
    type.launch = async (opts = {}, ...rest) => {
      const b = await launch(type === chromium ? { ...opts, args: [...(opts.args ?? []), ...AUDIO_ARGS] } : opts, ...rest);
      const nc = b.newContext.bind(b);
      b.newContext = async (...x) => wrapCtx(await nc(...scaled(drawnInSoftware, x)), drawnInSoftware);
      const np = b.newPage.bind(b);
      b.newPage = async (...x) => wrapPage(await np(...scaled(drawnInSoftware, x)), drawnInSoftware);
      return b;
    };
  }
}
const T0 = Date.now();
const log0 = console.log.bind(console);
console.log = (...a) => log0(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
const LIMIT = Number(process.env.E2E_TEST_TIMEOUT ?? 600) * SLOW;
setTimeout(() => {
  console.log(`FAIL watchdog: test still running after ${LIMIT} s`);
  process.exit(124);
}, LIMIT * 1000).unref();
