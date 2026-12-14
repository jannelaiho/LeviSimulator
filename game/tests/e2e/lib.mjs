// Shared helpers for the e2e tests: boot a player, condition polls instead of sleeps, PASS/FAIL lines, exit code.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BASE = (process.env.E2E_BASE ?? "http://127.0.0.1:8787").replace(/\/$/, "");
export const OUT = process.env.E2E_OUT ?? path.join(HERE, "out");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const SOFTWARE = (process.env.E2E_RENDER ?? (process.platform === "darwin" ? "gpu" : "software")) === "software";
export const GPU_ARGS = SOFTWARE
  ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
  : process.platform === "darwin"
    ? ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"]
    : ["--ignore-gpu-blocklist", "--enable-gpu"];

export async function shot(page, label, timeout = 30000) {
  const test = process.env.E2E_NAME ?? path.basename(process.argv[1] ?? "test", ".mjs");
  const file = path.join(OUT, "shots", `${test}_${label}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // a logic test on software WebGL draws only on request (preload.mjs): draw the frame this screenshot shows
  await page
    .evaluate(() => {
      if (!("__e2eDraw" in window)) return;
      window.__e2eDraw = 1;
      return new Promise((res) => {
        const t0 = performance.now();
        const f = () => (window.__e2eDraw === 0 || performance.now() - t0 > 60000 ? res() : setTimeout(f, 50));
        f();
      });
    })
    .catch(() => {});
  // the sheet that drops shadows for speed (preload.mjs) is off while a picture is taken
  const sheet = (off) =>
    page.evaluate((off) => void (document.getElementById("e2e-no-shadows") && (document.getElementById("e2e-no-shadows").disabled = off)), off).catch(() => {});
  await sheet(true);
  return page
    .screenshot({ path: file, timeout: timeout * SLOW })
    .catch((e) => (console.log(`(no screenshot "${label}": ${String(e.message).split("\n")[0]})`), null))
    .finally(() => sheet(false));
}

export const SLOW = Number(process.env.E2E_SLOW ?? 1);
export const SLACK = Number(process.env.E2E_SLACK ?? 4) * SLOW;

let failed = 0;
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
async function closeAll(browser) {
  const all = new Set(browsers);
  if (browser) all.add(browser);
  await Promise.all([...all].map((b) => b.close().catch(() => {})));
}

export async function exception(e) {
  const text = String(e?.stack ?? e);
  const first = text.split("\n")[0];
  check(false, `exception: ${first}`);
  const rest = text.split("\n").slice(1).join("\n");
  if (rest) console.log(rest);
  const pages = [...browsers].filter((b) => b.isConnected()).flatMap((b) => b.contexts().flatMap((c) => c.pages()));
  for (const [i, p] of pages.entries()) if (!p.isClosed()) await shot(p, `exception${pages.length > 1 ? i + 1 : ""}`, 10000);
}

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
export async function untilNode(pred, timeout = 15000, every = 100) {
  const t0 = Date.now();
  for (;;) {
    const v = await pred();
    if (v) return v;
    if (Date.now() - t0 > timeout * SLACK) return null;
    await sleep(every);
  }
}

/** Keys the in-page tap may send; the rest (KeyT needs a trusted event, chords, text fields) use Playwright's own press. */
const TAPPABLE = /^(Key[A-SU-Z]|Digit\d|Space|Tab|Escape|Enter|Arrow(Up|Down|Left|Right)|Backquote)$/;
const KEY_NAMES = { Space: " ", Tab: "Tab", Escape: "Escape", Enter: "Enter" };

/**
 * Makes a plain page.keyboard.press a tap that cannot be stretched into a hold. Playwright sends the key down, waits
 * for the page to answer it, and only then sends the key up, so on a slow software-WebGL frame the page sees a
 * press that lasted a whole frame and the game rightly reads a hold. Sending both events in one task keeps the
 * press short however slow the frame is.
 */
function tapInOneTask(page) {
  if (page.__tapInOneTask) return page;
  page.__tapInOneTask = true;
  const real = page.keyboard.press.bind(page.keyboard);
  page.keyboard.press = async (key, options) => {
    if (options?.delay || !TAPPABLE.test(key)) return real(key, options);
    const sent = await page
      .evaluate(
        ([code, name]) => {
          const a = document.activeElement;
          // anything focused but the page itself (a button, a link, a field) needs the browser's own key handling
          if (a && a !== document.body && a !== document.documentElement && a.tagName !== "CANVAS") return false;
          const k = /^Key/.test(code) ? code.slice(3).toLowerCase() : /^Digit/.test(code) ? code.slice(5) : name;
          const init = { code, key: k, bubbles: true, cancelable: true, composed: true };
          (a ?? document.body).dispatchEvent(new KeyboardEvent("keydown", init));
          (a ?? document.body).dispatchEvent(new KeyboardEvent("keyup", init));
          return true;
        },
        [key, KEY_NAMES[key] ?? key],
      )
      .catch(() => false);
    if (!sent) return real(key, options);
  };
  return page;
}

/**
 * While the pointer is locked on the canvas the browser sends every mouse event to the canvas, so Playwright finds
 * the canvas on top of any button it aims at and waits out its timeout. A player presses Esc before clicking a
 * button; page.click by selector does the same.
 */
function releasePointerForClicks(page) {
  if (page.__releasePointer) return page;
  page.__releasePointer = true;
  const real = page.click.bind(page);
  page.click = async (selector, options) => {
    const freed = await page
      .evaluate(() => {
        if (!document.pointerLockElement) return false;
        document.exitPointerLock();
        return true;
      })
      .catch(() => false);
    if (freed) await page.waitForFunction(() => !document.pointerLockElement, null, { timeout: 5000 }).catch(() => {});
    return real(selector, options);
  };
  return page;
}

export function watchErrors(page) {
  tapInOneTask(page);
  releasePointerForClicks(page);
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push("pageerror: " + e.message));
  page.on("crash", () => page.errors.push("PAGE CRASHED"));
  return page;
}
const NOISE = /WebSocket|websocket|ERR_|favicon|AudioContext encountered an error from the audio device/;
export const realErrors = (page, allow) => page.errors.filter((e) => !NOISE.test(e) && !(allow && allow.test(e)));
export const checkNoErrors = (name, page, allow) => {
  const errs = realErrors(page, allow);
  return check(errs.length === 0, `${name} console errors: ${JSON.stringify(errs.slice(0, 4))}`);
};

export const waitTitle = (page) => page.waitForSelector(".title.show", { timeout: 45000 * SLACK });
/**
 * Builds the chunk meshes the game would otherwise build in slices over the first ~20 s of play, during which the
 * sim runs at 6-18 of its 60 ticks a second on software WebGL and every wait in the test stretches. Building them at
 * the title costs about 1 s. Not for the measuring tools (look, render-bench, power-bench): they want the game's own
 * memory and cost, which this build inflates.
 */
export const buildChunks = (page) => page.evaluate(() => window.__levi?.world?.buildDeferred?.()).catch(() => {});
/**
 * Makes the page start with a saved character, as a returning player does, so the title offers "Play as" at once
 * instead of the character creator (about 3 s of every start). Only a browser with no saved characters is seeded; a
 * test about the creator (or a second page in one browser) does not call this; boot() does it with { seed: true }.
 */
export async function seedCharacter(page, name = "Tester" + Math.floor(Math.random() * 900 + 100)) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("levi.airport.played", "1");
    } catch {}
  });
  await page.addInitScript((name) => {
    try {
      if (localStorage.getItem("levisim.chars.v1")) return;
      const now = Date.now();
      localStorage.setItem(
        "levisim.chars.v1",
        JSON.stringify({ v: 1, active: "e2eseed", list: [{ id: "e2eseed", name, look: {}, created: now, played: now }] }),
      );
      window.__e2eSeeded = true;
    } catch {}
  }, name);
  return page;
}
export async function startNew(page) {
  if (await page.evaluate(() => !!window.__e2eSeeded && !!document.querySelector(".pf-acts [data-k=play]"))) {
    await page.click(".pf-acts [data-k=play]");
  } else if (await page.$(".pf-chars")) {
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
export const hudLive = () => {
  const c = document.querySelector(".hud-clock");
  return !!c?.textContent && c.offsetParent !== null && !!window.__levi?.state?.player;
};
export async function skipIntro(page, { timeoutMs = 45000 * SLACK, synthetic = false } = {}) {
  const t0 = Date.now();
  while (!(await page.evaluate(hudLive))) {
    if (Date.now() - t0 > timeoutMs) return false;
    // the intro skips on a press and hold: keep the key down until the HUD is up (or the hold has surely run out)
    if (synthetic) await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" })));
    else await page.keyboard.down("Space");
    await page.waitForFunction(hudLive, null, { timeout: 2500 * SLACK, polling: 50 }).catch(() => {});
    if (synthetic) await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" })));
    else await page.keyboard.up("Space");
  }
  await page.waitForTimeout(300);
  return true;
}
/** startNew + skip the intro; throws when the HUD never comes up. */
export async function enterGame(page, timeoutMs = 45000 * SLACK) {
  await startNew(page);
  if (!(await skipIntro(page, { timeoutMs }))) throw new Error("enterGame: HUD never came up");
}
export const webglRenderer = (page) =>
  page
    .evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : "no WebGL 2";
    })
    .catch(() => "unknown");
let said = false;
/**
 * Tests run with a neutral season and no weather events unless they opt in: a test that passes its own
 * date= / season= (e.g. season=live) or wx= (e.g. wx=live, wx=blizzard) keeps it.
 */
export const neutralQuery = (query = "") => (/(^|[?&])(date|season)=/.test(query) ? "" : "&season=off") + (/(^|[?&])wx=/.test(query) ? "" : "&wx=calm");
/** A query fragment to append after `?debug`: "date=…", "&date=…" and "?date=…" all become "&date=…". */
export const debugQuery = (query = "") => (query && !/^[?&]/.test(query) ? `&${query}` : query.replace(/^\?/, "&"));
/** True while a new trip is still in the Kittilä airport hall (src/airport), where every fresh trip starts. */
export async function inAirport(page) {
  // entering the hall takes a fade and a chunk load after the HUD is up: wait until it is in, gave up, or not an airport trip
  await until(
    page,
    () => {
      const s = window.__levi?.state;
      return !s || s.interior?.id === "airport" || !s.airport || !!s.airport.ride;
    },
    null,
    10000 * SLACK,
  );
  return page.evaluate(() => window.__levi?.state?.interior?.id === "airport");
}
/** Gets through the bus or taxi film the way a player does: after its grace second, holds a key until it ends. */
export async function skipRideFilm(page) {
  if (!(await page.evaluate(() => !!window.__levi.roadride?.active))) return;
  await page.waitForTimeout(800);
  await page.keyboard.down("Space");
  await page.waitForFunction(() => !window.__levi.roadride?.active, null, { timeout: 20000 * SLACK, polling: 50 }).catch(() => {});
  await page.keyboard.up("Space");
  await page.waitForTimeout(500);
}
/**
 * Leaves the airport hall the way a player does: stand at the doors, E, then 1 for the airport bus. Resolves true once
 * the player is on foot in Levi, false when they were not in the hall.
 */
export async function leaveAirport(page) {
  if (!(await inAirport(page))) return false;
  await page.evaluate(() => {
    const d = window.__levi.airport.doors;
    window.__levi.commands.push({ type: "interiorWarp", x: d.x, z: d.z, yaw: Math.PI });
  });
  await until(page, () => window.__levi.state.interior?.z > 6, null, 5000 * SLACK);
  await page.waitForTimeout(300);
  await page.keyboard.press("e");
  await page.waitForSelector('.slot[data-i="0"]', { timeout: 10000 * SLACK });
  await page.keyboard.press("1");
  // done once the ride's black screen has lifted and the trip remembers the ride
  const out = await until(
    page,
    () => !window.__levi.state.interior && window.__levi.state.player.mode === "walk" && !!window.__levi.state.airport?.ride,
    null,
    15000 * SLACK,
  );
  await skipRideFilm(page);
  return out;
}
export async function boot(page, { query = "", online = false, seed = false, airport = false } = {}) {
  query = debugQuery(query);
  // a saved trip's title offers the airport arrival in a card that covers Play: tests have already "flown in"
  await page.addInitScript(() => {
    try {
      localStorage.setItem("levi.airport.played", "1");
    } catch {}
  });
  if (seed) await seedCharacter(page);
  await page.goto(`${BASE}/?debug${query}${neutralQuery(query)}`);
  await waitTitle(page);
  await buildChunks(page);
  if (!said) {
    said = true;
    console.log("webgl:", await webglRenderer(page));
  }
  await enterGame(page);
  // a fresh trip starts in the airport hall; most tests begin in Levi, so they leave it by bus first
  if (!airport && (await inAirport(page)) && !(await leaveAirport(page))) throw new Error("boot: could not leave the airport hall");
  if (online) await page.waitForFunction(() => window.__leviNet?.client.status === "online", null, { timeout: 30000 * SLACK, polling: 50 });
  return page;
}
export const sharedClock = (page, timeout = 30000) =>
  page.waitForFunction(() => window.__leviNet?.client.status === "online" && !!window.__levi.state.clockShared, null, {
    timeout: timeout * SLACK,
    polling: 50,
  });
export async function worldTo(page, minutes) {
  await page.evaluate((m) => {
    const s = window.__levi.state,
      c = window.__leviClock;
    c.debugOffsetMs += (((((m - (s.time % 1440)) % 1440) + 1440) % 1440) * 1000) / c.timeScale;
  }, minutes);
  return until(page, (m) => ((((window.__levi.state.time % 1440) - m) % 1440) + 1440) % 1440 < 30, minutes, 10000);
}
