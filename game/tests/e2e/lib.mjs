// Shared helpers for the e2e tests: boot a player, condition polls instead of sleeps, PASS/FAIL lines, exit code.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Server under test (run.sh sets it from its first argument). */
export const BASE = (process.env.E2E_BASE ?? "http://127.0.0.1:8787").replace(/\/$/, "");
/** Logs + screenshots (gitignored). */
export const OUT = process.env.E2E_OUT ?? path.join(HERE, "out");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Chromium launch flags for WebGL 2.
 *  - gpu (default on macOS): ANGLE on Metal. Without these flags headless Chromium draws the game on the CPU.
 *  - software (default elsewhere; E2E_RENDER=software|gpu overrides): SwiftShader, for machines without a GPU
 *    such as CI runners. Chromium no longer falls back to it by itself: --enable-unsafe-swiftshader allows it.
 */
export const SOFTWARE = (process.env.E2E_RENDER ?? (process.platform === "darwin" ? "gpu" : "software")) === "software";
export const GPU_ARGS = SOFTWARE
  ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
  : process.platform === "darwin"
    ? ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"]
    : ["--ignore-gpu-blocklist", "--enable-gpu"];

/** Screenshot to <out>/shots/<test>_<label>.png (test = the job name from run.sh); returns the PNG buffer. */
export async function shot(page, label, timeout = 30000) {
  const test = process.env.E2E_NAME ?? path.basename(process.argv[1] ?? "test", ".mjs");
  const file = path.join(OUT, "shots", `${test}_${label}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // a screenshot is evidence, not a check: on a stalled page it is skipped (null) instead of ending the test
  return page
    .screenshot({ path: file, timeout: timeout * SLOW })
    .catch((e) => (console.log(`(no screenshot "${label}": ${String(e.message).split("\n")[0]})`), null));
}

/**
 * Every poll timeout is multiplied by this (default 4). A poll returns the moment its condition holds, so the
 * slack costs nothing on a healthy run; it keeps a busy machine (other jobs, parallel workers) from failing tests.
 */
/** E2E_SLOW (default 1): one factor for a slow machine; every time limit of the suite is multiplied by it. */
export const SLOW = Number(process.env.E2E_SLOW ?? 1);
export const SLACK = Number(process.env.E2E_SLACK ?? 4) * SLOW;

let failed = 0;
/** One verdict line: "PASS msg" / "FAIL msg" (run.sh counts them). */
export const check = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) failed++;
  return !!cond;
};

// Every browser a test launches, so that a test that dies can still screenshot its pages and close them.
const browsers = new Set();
for (const type of [chromium, firefox, webkit]) {
  const launch = type.launch.bind(type);
  type.launch = async (...a) => {
    const b = await launch(...a);
    browsers.add(b);
    b.on("disconnected", () => browsers.delete(b));
    return b;
  };
}
/** Close `browser` and every other browser this test launched; a browser that will not close is left to the exit. */
async function closeAll(browser) {
  const all = new Set(browsers);
  if (browser) all.add(browser);
  await Promise.all([...all].map((b) => b.close().catch(() => {})));
}

/**
 * Record an exception as a FAIL line with its stack and screenshot every page that is still alive. The test goes
 * on: a top-level `catch (e) { await exception(e); }` lets the checks after it run and finish() exit non-zero.
 */
export async function exception(e) {
  const text = String(e?.stack ?? e);
  const first = text.split("\n")[0];
  check(false, `exception: ${first}`);
  const rest = text.split("\n").slice(1).join("\n");
  if (rest) console.log(rest);
  const pages = [...browsers].filter((b) => b.isConnected()).flatMap((b) => b.contexts().flatMap((c) => c.pages()));
  for (const [i, p] of pages.entries()) if (!p.isClosed()) await shot(p, `exception${pages.length > 1 ? i + 1 : ""}`, 10000);
}

// A throw that no test code catches, or a rejected promise nobody awaits, ends the test as a failure: Node's own
// exit would print no FAIL line and take no screenshot. Node reports a throw at the top level as either event
// (depending on --import), so both get the same FAIL line. A second error while the first is handled is only logged.
let dying = false;
const died = async (e, origin) => {
  if (dying) return void console.log(`(${origin} while ending the test: ${String(e?.stack ?? e).split("\n")[0]})`);
  dying = true;
  // the screenshots and closes must not hang the test: the preload watchdog would report a hang instead
  setTimeout(() => process.exit(1), 60000 * SLOW).unref();
  await exception(e).catch(() => {});
  await closeAll();
  console.log("SOME FAILED");
  process.exit(1);
};
process.on("uncaughtException", (e, origin) => void died(e, origin));
process.on("unhandledRejection", (e) => void died(e, "unhandledRejection"));

/** Close the browser, print the summary, exit non-zero when a check failed. */
export async function finish(browser) {
  await closeAll(browser);
  console.log(failed ? "SOME FAILED" : "ALL OK");
  process.exit(failed ? 1 : 0);
}

/**
 * The test cannot mean anything on this machine (no WebGL 2 in this browser, no audio clock, ...): say so with a
 * "SKIP reason" line and stop. run.sh lists skipped tests; a skip is never counted as a pass.
 */
export async function skip(browser, reason) {
  await closeAll(browser);
  console.log("SKIP " + reason);
  process.exit(0);
}

/**
 * The feature under test is switched off in this build (src/flags.ts). Tests detect that from the page, so a
 * held-back feature's test runs against a build made with `VITE_FLAGS=<name> npx vite build`.
 */
export const skipFlagOff = (browser, name, why = "") =>
  skip(browser, `${name.toUpperCase()}_ENABLED is off in this build${why}; to run it, build with VITE_FLAGS=${name}`);

/** Frames per second the page draws right now (measured over `ms`). */
export const frameRate = (page, ms = 3000) =>
  page.evaluate(
    (ms) =>
      new Promise((res) => {
        let n = 0;
        const t0 = performance.now();
        // (at least 3 frames, or 5 x ms at most: a page that draws a frame every few seconds still gets a number)
        const f = () => {
          n++;
          const t = performance.now() - t0;
          if ((t >= ms && n > 3) || t >= ms * 5) res((n - 1) / (t / 1000));
          else requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      }),
    ms,
  );
/**
 * For tests that measure real time (clocks, beat timing): below 10 frames a second the game's simulation falls
 * behind real time (at most 8 fixed steps a frame), so their numbers mean nothing. Skips the test then, e.g.
 * with software rendering on a CI runner. Call it once the game is up on every page of the test.
 */
export async function needRealTime(browser, pages, what) {
  const fps = Math.min(...(await Promise.all(pages.map((p) => frameRate(p)))));
  console.log(`frame rate: ${fps.toFixed(1)} fps`);
  if (fps < 10)
    await skip(
      browser,
      `${what}: the game draws ${fps.toFixed(1)} frames a second here (software rendering?), below 10 the simulation is slower than real time and ${what} timing cannot be measured`,
    );
}

/**
 * Poll `fn(arg)` in the page until it returns something truthy; returns that value (JSON), or null after
 * `timeout` ms. Never throws: the caller turns a null into a FAIL line.
 */
export const until = (page, fn, arg, timeout = 15000) =>
  page.waitForFunction(fn, arg, { timeout: timeout * SLACK, polling: 50 }).then(
    (h) => h.jsonValue(),
    () => null,
  );
/**
 * Wait until the page's sim has run `seconds` of sim time (window.__levi.simClock, fixed steps), not wall time: on
 * a machine too busy to keep up with real time the wait gets longer instead of the test seeing too little happen.
 * Throws when the sim did not get there in a generous wall-clock limit (it is paused, or stalled): what the test
 * checks next would fail for a reason it cannot name.
 */
export async function simWait(page, seconds) {
  const [t0, target] = await page.evaluate(
    (s) => [window.__levi.simClock.ticks, window.__levi.simClock.ticks + Math.ceil(s / window.__levi.simClock.dt - 1e-9)],
    seconds,
  );
  if (!(await until(page, (t) => window.__levi.simClock.ticks >= t, target, 5000 + seconds * 2000))) throw new Error(await stalled(page, t0, seconds));
  return true;
}
/** The message for a sim that did not run: how far it got. */
const stalled = async (page, t0, seconds) => {
  const ran = await page.evaluate((t0) => (window.__levi.simClock.ticks - t0) * window.__levi.simClock.dt, t0).catch(() => null);
  return `the sim stalled: ${ran === null ? "the page is gone" : `${ran.toFixed(2)} of ${seconds} sim s ran`} (paused, or the machine cannot keep up)`;
};
/**
 * until() with its limit in sim time: poll `fn(arg)` in the page until it returns something truthy (that value), or
 * null once the sim has run `seconds` without it. For what the game does in its own time (a taxi driving up, a ride),
 * so a slow machine is given the same game time as a quick one. The wall-clock limit is only a backstop: hitting it
 * means the sim stalled, which throws; so does a condition that throws in the page (a test bug, named as one).
 */
export const untilSim = async (page, fn, arg, seconds) => {
  const t0 = await page.evaluate(() => window.__levi.simClock.ticks);
  const r = await until(
    page,
    ({ src, arg, t0, n }) => {
      let v;
      try {
        v = new Function(`return (${src})`)()(arg);
      } catch (e) {
        return { err: String(e?.stack ?? e) };
      }
      if (v) return { v };
      return (window.__levi.simClock.ticks - t0) * window.__levi.simClock.dt > n ? { v: null } : false;
    },
    { src: fn.toString(), arg, t0, n: seconds },
    5000 + seconds * 2000,
  );
  if (!r) throw new Error(await stalled(page, t0, seconds));
  if (r.err) throw new Error(`untilSim: the condition threw in the page: ${r.err}`);
  return r.v;
};
/** Poll a node-side async predicate (for conditions that span two pages). */
export async function untilNode(pred, timeout = 15000, every = 100) {
  const t0 = Date.now();
  for (;;) {
    const v = await pred();
    if (v) return v;
    if (Date.now() - t0 > timeout * SLACK) return null;
    await sleep(every);
  }
}

/** Collect console errors + page errors + a page crash on page.errors. */
export function watchErrors(page) {
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push("pageerror: " + e.message));
  page.on("crash", () => page.errors.push("PAGE CRASHED"));
  return page;
}
// not the game's: sockets and requests the tests cut on purpose, and Chromium losing the audio device when the
// machine is overloaded ("The AudioContext encountered an error from the audio device or the WebAudio renderer")
const NOISE = /WebSocket|websocket|ERR_|favicon|AudioContext encountered an error from the audio device/;
/** Errors that are not socket / network noise (tests close sockets on purpose) nor matched by `allow`. */
export const realErrors = (page, allow) => page.errors.filter((e) => !NOISE.test(e) && !(allow && allow.test(e)));
export const checkNoErrors = (name, page, allow) => {
  const errs = realErrors(page, allow);
  return check(errs.length === 0, `${name} console errors: ${JSON.stringify(errs.slice(0, 4))}`);
};

/** The title screen is up (world built, shaders compiled): ~5 s alone, much longer on a busy machine. */
export const waitTitle = (page) => page.waitForSelector(".title.show", { timeout: 45000 * SLACK });
/** Title screen: create a character (profiles) and press Play. */
export async function startNew(page) {
  if (await page.$(".pf-chars")) {
    await page.click(".pf-acts [data-k=new]");
    const nm = await page.waitForSelector("input[data-k=name]", { timeout: 10000 * SLACK }).catch(() => null);
    if (nm && !(await nm.inputValue())) await nm.fill("Tester" + Math.floor(Math.random() * 900 + 100));
    await page.click("[data-k=ok]");
    await page
      .waitForFunction(() => /Play as|Continue as/.test(document.querySelector(".pf-acts [data-k=play]")?.textContent ?? ""), null, { timeout: 10000 * SLACK })
      .catch(() => {});
    await page.click(".pf-acts [data-k=play]");
  } else await page.click("[data-a=new]");
}
/** In-page: the HUD clock is on screen and the sim state exists. */
export const hudLive = () => {
  const c = document.querySelector(".hud-clock");
  return !!c?.textContent && c.offsetParent !== null && !!window.__levi?.state?.player;
};
/**
 * Skip the intro: send Space until the HUD is live. `synthetic` dispatches the key event in the page (phones have
 * no keyboard; the game listens for the event all the same).
 */
export async function skipIntro(page, { timeoutMs = 45000 * SLACK, synthetic = false } = {}) {
  const t0 = Date.now();
  while (!(await page.evaluate(hudLive))) {
    if (Date.now() - t0 > timeoutMs) return false;
    if (synthetic) await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" })));
    else await page.keyboard.press("Space");
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(300); // let the first in-game ticks run
  return true;
}
/** startNew + skip the intro; throws when the HUD never comes up. */
export async function enterGame(page, timeoutMs = 45000 * SLACK) {
  await startNew(page);
  if (!(await skipIntro(page, { timeoutMs }))) throw new Error("enterGame: HUD never came up");
}
/** What draws WebGL in this browser ("ANGLE (Apple, ANGLE Metal Renderer: ...)", "... SwiftShader ..."): one log line per test. */
export const webglRenderer = (page) =>
  page
    .evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : "no WebGL 2";
    })
    .catch(() => "unknown");
let said = false;
/** Open the game, create a character, skip the intro; returns when the HUD is live (and online, if asked). */
/**
 * (wx) (season) Tests run with a neutral season and no weather events unless they opt in: a test that passes its own
 * date= / season= (e.g. season=live) or wx= (e.g. wx=live, wx=blizzard) keeps it.
 */
export const neutralQuery = (query = "") => (/[?&](date|season)=/.test(query) ? "" : "&season=off") + (/[?&]wx=/.test(query) ? "" : "&wx=calm");
export async function boot(page, { query = "", online = false } = {}) {
  await page.goto(`${BASE}/?debug${query}${neutralQuery(query)}`);
  await waitTitle(page);
  if (!said) {
    said = true;
    console.log("webgl:", await webglRenderer(page));
  }
  await enterGame(page);
  if (online) await page.waitForFunction(() => window.__leviNet?.client.status === "online", null, { timeout: 30000 * SLACK, polling: 50 });
  return page;
}
/** Online + the shared world clock has arrived (state.time follows the server). */
export const sharedClock = (page, timeout = 30000) =>
  page.waitForFunction(() => window.__leviNet?.client.status === "online" && !!window.__levi.state.clockShared, null, {
    timeout: timeout * SLACK,
    polling: 50,
  });
/**
 * Fast-forward this client's world to `minutes` past midnight with the debug clock offset (online, state.time is
 * locked to the shared clock: writing it directly does nothing). Resolves once state.time shows it, null on timeout.
 */
export async function worldTo(page, minutes) {
  await page.evaluate((m) => {
    const s = window.__levi.state,
      c = window.__leviClock;
    c.debugOffsetMs += ((((m - (s.time % 1440)) % 1440) + 1440) % 1440) * 1000;
  }, minutes);
  return until(page, (m) => ((((window.__levi.state.time % 1440) - m) % 1440) + 1440) % 1440 < 30, minutes, 10000);
}
