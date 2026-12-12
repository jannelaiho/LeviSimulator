// Suite preload (node --import ./preload.mjs): applied to every test without touching the test's own code.
//  1. room:     every page.goto() gets &room=$E2E_ROOM so parallel tests never share a multiplayer room.
//  5. timing:   every console.log line is prefixed with the seconds since the test started.
import { chromium, webkit } from "playwright";
const room = process.env.E2E_ROOM;
const LOW = process.env.E2E_GFX === "low";
const SLOW = Number(process.env.E2E_SLOW ?? 1);
const AUDIO_ARGS = process.env.E2E_AUDIO === "null" ? ["--mute-audio", "--disable-audio-output"] : ["--mute-audio"];
const SOFTWARE = (process.env.E2E_RENDER ?? (process.platform === "darwin" ? "gpu" : "software")) === "software";
const SCALE = SOFTWARE ? Number(process.env.E2E_SCALE ?? 0.5) : 0;
const scaled = (isChromium, x) => (isChromium && SCALE > 0 ? [{ ...(x[0] ?? {}), deviceScaleFactor: SCALE }, ...x.slice(1)] : x);
// Software WebGL spends ~90% of a frame drawing (about 0.3 frames a second with two pages on 4 cores), so a logic test
// there draws only what it looks at: a frame the test asks for (window.__e2eDraw, set by shot() in lib.mjs) and the
// frame a phone photo copies. Not even the title screen is drawn: compiling the shaders for a first frame took ~10 s of
// every start, and the first screenshot compiles them anyway. E2E_DRAW=all draws every frame.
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

// Software raster paints every blurred box-shadow and text-shadow of the HUD again whenever it changes, which kept the
// page at 8-14 simulation ticks a second of 60 on 4 cores (47 without them): a logic test has no use for the shadows.
// shot() in lib.mjs switches this sheet off for the frame it photographs.
const noShadows = () => {
  document.addEventListener("DOMContentLoaded", () => {
    const s = document.createElement("style");
    s.id = "e2e-no-shadows";
    s.textContent = "*,*::before,*::after{box-shadow:none!important;text-shadow:none!important}";
    document.head.append(s);
  });
};

const drawLess = () => {
  let gfx;
  window.__e2eDraw = 0;
  Object.defineProperty(window, "__gfx", {
    configurable: true,
    get: () => gfx,
    set(v) {
      gfx = v;
      // no shader warm-up either: it compiles every material in the background for frames that are never drawn
      if (v.renderer) v.renderer.compileAsync = undefined;
      const render = v.render.bind(v);
      v.render = (scene, camera, outdoor) => {
        if (window.__e2eDraw > 0 || window.__levi?.phone?.wantShot) {
          if (window.__e2eDraw > 0) window.__e2eDraw--;
          return render(scene, camera, outdoor);
        }
        // what three.js's render() would have updated, for the code that reads world matrices (bubbles, labels)
        if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
        if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      };
    },
  });
};

if (room) {
  const wrapPage = async (p, isChromium) => {
    if (p.__e2eWrapped) return p;
    p.__e2eWrapped = true;
    if (LOW && FRAME_SKIP > 1) await p.addInitScript(capFrames, FRAME_SKIP);
    // Chromium only: WebKit is not on SwiftShader, and ios counts drawn frames
    if (DRAW_LESS && isChromium) {
      await p.addInitScript(drawLess);
      await p.addInitScript(noShadows);
    }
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
  const wrapCtx = (c, isChromium) => {
    const np = c.newPage.bind(c);
    c.newPage = async (...a) => wrapPage(await np(...a), isChromium);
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
      b.newContext = async (...x) => wrapCtx(await nc(...scaled(isChromium, x)), isChromium);
      const np = b.newPage.bind(b);
      b.newPage = async (...x) => wrapPage(await np(...scaled(isChromium, x)), isChromium);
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
