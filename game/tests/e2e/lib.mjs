// Shared helpers for the e2e tests: boot a player, condition polls instead of sleeps, PASS/FAIL lines, exit code.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import { holdDraws } from "./helpers/holdDraws.mjs";
import { fakePointerLock } from "./helpers/pointerLock.mjs";

export * as play from "./helpers/play.mjs";
export { phoneContext } from "./helpers/playerLooks.mjs";
export { recordSounds, saveSounds, takeSounds } from "./helpers/soundLog.mjs";
export { thumbs } from "./helpers/thumbs.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BASE = (process.env.E2E_BASE ?? "http://127.0.0.1:8787").replace(/\/$/, "");
export const OUT = process.env.E2E_OUT ?? path.join(HERE, "out");
export const chairLift = (page, depths = [4, 2, 7]) =>
  page.evaluate((ds) => {
    const L = window.__levi;
    const ls = L.world.features.lifts.filter((q) => q.type === "chair_lift" && q.points.length >= 2);
    const l = ls.find((q) => L.spots.get(`lift:${q.id}`)) ?? ls[0];
    return { id: l.id, name: l.name, points: l.points.slice(0, 2), stands: ds.map((d) => L.spots.stand(`lift:${l.id}`, d)) };
  }, depths);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const SOFTWARE = (process.env.E2E_RENDER ?? (process.platform === "darwin" ? "gpu" : "software")) === "software";
export const GPU_ARGS = SOFTWARE
  ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
  : process.platform === "darwin"
    ? ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"]
    : ["--ignore-gpu-blocklist", "--enable-gpu"];

function shotFile(label) {
  const test = process.env.E2E_NAME ?? path.basename(process.argv[1] ?? "test", ".mjs");
  const file = path.join(OUT, "shots", `${test}_${label}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

export async function shot(page, label, timeout = 30000) {
  const file = shotFile(label);
  // a logic test on software WebGL draws only on request (preload.mjs): draw the frame this screenshot shows
  await page
    .evaluate((seeded) => {
      if (!("__e2eDraw" in window)) return;
      if (seeded) {
        // an open menu halves the game's frame rate, so one seeded frame may be skipped
        window.__e2eDraw = 2;
        return window.__seed.run(2);
      }
      window.__e2eDraw = 1;
      return new Promise((res) => {
        const t0 = performance.now();
        const f = () => (window.__e2eDraw === 0 || performance.now() - t0 > 60000 ? res() : setTimeout(f, 50));
        f();
      });
    }, standing.has(page))
    .catch(() => {});
  const sheet = (off) =>
    page.evaluate((off) => void (document.getElementById("e2e-no-shadows") && (document.getElementById("e2e-no-shadows").disabled = off)), off).catch(() => {});
  await sheet(true);
  return page
    .screenshot({ path: file, timeout: timeout * SLOW })
    .catch((e) => (console.log(`(no screenshot "${label}": ${String(e.message).split("\n")[0]})`), null))
    .finally(() => sheet(false));
}

const drawView = ({ at, offset, fov, type = "image/png", aim = false }) => {
  const L = window.__levi;
  const indoors = !!L.state.interior;
  // indoors the player's position stays at the door they came in by
  const me = L.state.interior ?? L.state.player;
  const { x, z } = at ?? me;
  const y = at ? (at.y ?? (indoors ? me.y : L.world.heightAt(x, z)) + 1) : me.y + 1;
  const camera = aim ? L.camera : new L.camera.constructor().copy(L.camera, false);
  if (offset) {
    camera.position.set(x + offset[0], y + offset[1], z + offset[2]);
    camera.lookAt(x, y, z);
    camera.fov = fov;
  }
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  if (aim) return;
  // the sky and the unseen ground follow the camera the game last drew with
  if (!indoors) {
    L.world.update(0, camera);
    L.world.cullTerrain(camera);
  }
  window.__e2eDraw = (window.__e2eDraw ?? 0) + 1;
  window.__gfx.render(indoors ? L.interiors.scene : L.scene, camera, !indoors);
  const room = indoors && L.interiors.layout(L.state.interior.id).rooms.find((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  const { x: cx, y: cy, z: cz } = camera.position;
  const outside = indoors && !(room && cx > room.x0 && cx < room.x1 && cz > room.z0 && cz < room.z1 && cy > 0 && (room.outdoor || cy < room.h));
  return { url: window.__gfx.renderer.domElement.toDataURL(type, 0.9), outside };
};
/** The first close-up of a page compiles shaders for about half a minute on software WebGL and the page sends nothing meanwhile: call this before the players do anything together. */
export async function warmCloseUps(page) {
  await page.evaluate(drawView, { offset: [4, 2, 4], fov: 45 });
}
/** Outdoors the game picks whom it draws by its own camera, so a view from elsewhere has to be its camera for a few frames. In a room everyone is drawn. */
const SEEN_FRAMES = 1;
/** A seeded page that stands still is given this many frames for the game's frame cap to let one through. */
const STILL_FRAMES = 60;
/** Runs in the page. */
const holdView = (draw, view) => {
  const { camera, drive, rig } = window.__levi;
  const { fov } = camera;
  const wanted = camera.position.clone();
  const { camera: driveCamera } = drive;
  const { update } = rig;
  let frames = 0;
  const aim = () => {
    draw({ ...view, aim: true });
    wanted.copy(camera.position);
    frames++;
  };
  drive.camera = () => {
    aim();
    return true;
  };
  rig.update = (...args) => {
    update.apply(rig, args);
    aim();
  };
  return {
    ready: () => frames >= SEEN_FRAMES,
    lost: () => camera.position.distanceTo(wanted) > 1,
    release: () => {
      drive.camera = driveCamera;
      rig.update = update;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    },
  };
};
/** A script for `page.evaluate`: waits for `when` and `moves`, and for the game to have drawn people for the view, then takes the picture. */
const pictureScript = (view, { when = null, both = null, timeout }) => `new Promise((resolve, reject) => {
  const SEEN_FRAMES = ${SEEN_FRAMES};
  const draw = ${drawView};
  const view = ${JSON.stringify(view)};
  const when = ${when ?? "null"};
  const moves = ${both ? `(${holdMoves})(${JSON.stringify({ ...both, settle: SETTLE_FRAMES })})` : "null"};
  const held = view.offset && !window.__levi.state.interior ? (${holdView})(draw, view) : null;
  const finish = (done, value) => {
    moves?.release();
    held?.release();
    done(value);
  };
  const end = performance.now() + ${Number(timeout)};
  const tick = () => {
    try {
      const seen = !held || held.ready();
      if (seen && (!moves || moves.met()) && (!when || when())) {
        if (held?.lost()) finish(resolve, { lost: true });
        else finish(resolve, draw(view));
      } else if (performance.now() > end) finish(resolve, seen ? { late: moves?.where() ?? "" } : { unseen: true });
      else requestAnimationFrame(tick);
    } catch (e) {
      finish(reject, e);
    }
  };
  const runStill = (left) => {
    if (held.ready()) tick();
    else if (!left) finish(resolve, { unseen: true });
    else window.__seed.run(1).then(() => runStill(left - 1), (e) => finish(reject, e));
  };
  if (held && window.__seed?.standsStill()) runStill(${STILL_FRAMES});
  else tick();
})`;
/** A first view from a new side may compile shaders for half a minute before the game's next frame. */
const VIEW_TIMEOUT_MS = 60000;
async function takeView(page, name, view, wait) {
  const shot = await page.evaluate(pictureScript(view, wait));
  if (shot.unseen) throw new Error(`${name}: the game drew no frame from this view, so the picture could lack people who are there`);
  if (shot.lost)
    throw new Error(`${name}: the game moved its camera away from this view (the player's own eyes, for one), so the picture could lack people who are there`);
  return shot;
}
const CANVAS_SHOT_OPTIONS = ["at", "offset", "fov", "when", "both", "timeout"];
/** At one frame a second a drawn body is far behind its pose: indoors it goes a third of the way in a frame, however long that was. */
const SETTLE_FRAMES = 8;
/** Runs in the page. No hand move of these kinds goes past `t` while it holds, so that a slow page cannot draw one player's ahead of the other's. */
const holdMoves = ({ own, friend = own, t, settle }) => {
  const { local, remote } = window.__levi.hands;
  const queue = Object.getPrototypeOf(local.q);
  const { step } = queue;
  if (step.holds) throw new Error("canvasShot: this page is already waiting for a picture with `both`");
  const kindOf = (q) => (q === local.q ? own : friend);
  const held = function (dt, ok) {
    const { cur } = this;
    if (!ok || cur?.kind !== kindOf(this) || cur.t + dt < t) return step.call(this, dt, ok);
    cur.t = t;
    return null;
  };
  held.holds = true;
  queue.step = held;
  const there = (q) => q.cur?.kind === kindOf(q) && q.cur.t === t;
  let frames = 0;
  return {
    met: () => {
      frames = there(local.q) && [...remote.map.values()].some((e) => there(e.q)) ? frames + 1 : 0;
      return frames > settle;
    },
    where: () =>
      `the own ${own} was at ${local.q.cur?.kind === own ? local.q.cur.t.toFixed(2) : "no"} s, the friend's ${friend} at ${[...remote.map.values()].map(({ q }) => (q.cur?.kind === friend ? q.cur.t.toFixed(2) : "no")).join(" and ") || "no"} s`,
    release: () => void (queue.step = step),
  };
};
/**
 * A picture read from the game's canvas, for when `page.screenshot` times out (two players at a large size in a cloud session).
 * No HUD: only the scene. `offset` ([dx, dy, dz] from `at`, the player without it) looks from another side, where the game
 * camera is held until the picture is taken, so that the game draws the people seen from there; without it the game camera is used. `when` runs in the page and the frame is drawn in the same task it first returns true, to catch a punch landing.
 * `both: { own: "clink", t: 0.45 }` draws the page's own hand move and a friend's (`friend`, when theirs is another kind) both `t`
 * seconds in: the one ahead waits there for the other, and both a few frames more until their drawn bodies have caught up. In a room `at` is in room metres, as for `closeUps`. Returns the file.
 * Throws when `when` or `both` did not come true in `timeout` ms, for a name that is not a text, for an option it does not know and
 * when the camera would stand outside the room of the point, or the game would not draw the people of the view.
 */
export async function canvasShot(page, label, options = {}) {
  if (typeof label !== "string" || !label)
    throw new Error(
      `canvasShot: the second argument is the name of the picture, a text, not ${label === "" ? "an empty one" : label === null ? "null" : `a value of type ${typeof label}`}`,
    );
  const unknown = Object.keys(options).filter((key) => !CANVAS_SHOT_OPTIONS.includes(key));
  if (unknown.length) throw new Error(`canvasShot "${label}": no such option as ${unknown.join(", ")}; it takes ${CANVAS_SHOT_OPTIONS.join(", ")}`);
  const { at = null, offset = null, fov = 45, when = null, both = null, timeout = both || offset ? VIEW_TIMEOUT_MS : 15000 } = options;
  if (both && !(typeof both.own === "string" && both.t > 0))
    throw new Error('canvasShot: `both` needs the kind of the own hand move and a time, as { own: "clink", t: 0.45 }');
  if (at && !offset) throw new Error("canvasShot: `at` needs an `offset` to look at it from");
  const shot = await takeView(page, `canvasShot "${label}"`, { at, offset, fov, type: "image/jpeg" }, { when, both, timeout });
  if (shot.late !== undefined)
    throw new Error(
      `canvasShot "${label}": ${[both && "`both`", when && "`when`"].filter(Boolean).join(" with ")} did not come true in ${timeout} ms${shot.late && `: ${shot.late}`}`,
    );
  if (offset && shot.outside)
    throw new Error(
      `canvasShot "${label}": the page is in a room and the camera would stand outside the room of the point, so the picture would be a wall. In a room \`at\` is in room metres, as \`state.interior.x\` and \`z\` are, not world metres; keep \`offset\` inside the walls`,
    );
  const { url } = shot;
  const file = shotFile(label).replace(/png$/, "jpg");
  fs.writeFileSync(file, url.slice(url.indexOf(",") + 1), "base64");
  return file;
}

const CANVAS_FILM_OPTIONS = ["at", "offset", "fov", "timeout"];
/**
 * `canvasShot` at once and again after each `everyMs` of sim time (`simWait`), `seconds` of it in all, for a script of its own, whose canvas reads
 * black on a page that draws only on request. The page stands still while a picture is taken (half a minute for a first new view on
 * software WebGL), so how long the pictures take leaves none out. Returns the files in order, each named after `label`,
 * its number and the wall seconds since the start.
 */
export async function canvasFilm(page, label, { everyMs, seconds, ...view } = {}) {
  if (typeof label !== "string" || !label) throw new Error("canvasFilm: the second argument is the name of the film, a text");
  if (!(everyMs > 0 && seconds > 0)) throw new Error(`canvasFilm "${label}": \`everyMs\` and \`seconds\` must both be above 0`);
  const unknown = Object.keys(view).filter((key) => !CANVAS_FILM_OPTIONS.includes(key));
  if (unknown.length)
    throw new Error(`canvasFilm "${label}": no such option as ${unknown.join(", ")}; it takes everyMs, seconds, ${CANVAS_FILM_OPTIONS.join(", ")}`);
  const files = [];
  const start = performance.now();
  for (let played = 0; played <= seconds * 1000; played += everyMs) {
    if (played) await simWait(page, everyMs / 1000);
    const at = ((performance.now() - start) / 1000).toFixed(1);
    files.push(await canvasShot(page, `${label}-${String(files.length + 1).padStart(3, "0")}-${at}s`, view));
  }
  return files;
}

/**
 * Saves a picture of the point `at` ({ x, z, y? }, the floor or ground without y; the player at their height when null) from each camera offset in `views` ({ name: [dx, dy, dz] }),
 * moving the game camera there for each, as `canvasShot` does. Returns { name: file }, and `outside` with the names of the views whose camera stands outside the room of the point.
 */
export async function closeUps(page, label, at, views, { fov = 45 } = {}) {
  if ("outside" in views) throw new Error("closeUps: a view cannot be called outside, the result uses that name");
  const files = {};
  // one page call per view, so the page can answer the server between two pictures
  for (const [name, offset] of Object.entries(views)) {
    const file = shotFile(`${label}-${name}`);
    const { url, outside } = await takeView(page, `closeUps "${label}-${name}"`, { at, offset, fov }, { timeout: VIEW_TIMEOUT_MS });
    if (outside) (files.outside ??= []).push(name);
    fs.writeFileSync(file, url.slice(url.indexOf(",") + 1), "base64");
    files[name] = file;
  }
  return files;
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

export const skipPart = (reason) => console.log("SKIPPED PART " + reason);

export async function skip(browser, reason) {
  await closeAll(browser);
  console.log("SKIP " + reason);
  process.exit(0);
}

export const skipFlagOff = (browser, name, why = "") =>
  skip(browser, `${name.toUpperCase()}_ENABLED is off in this build${why}; to run it, build with VITE_FLAGS=${name}`);

export const frameRate = (page, ms = 3000) =>
  page.evaluate(
    (ms) =>
      new Promise((res) => {
        let n = 0;
        const t0 = performance.now();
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

/** Pages whose own timers stand still unless frames are run: `waitForFunction` polls with them, so it would look only once. */
export const standing = new WeakSet();

/**
 * Polls `fn(arg)` in the page until truthy; null after `timeout` ms. It does not throw when the time runs out, except on a seeded page,
 * where nothing runs the frames it may be waiting for. A number as `arg` with no `timeout` after it throws: it is most likely a timeout in the wrong place.
 */
export function until(page, fn, arg, ...rest) {
  if (typeof arg === "number" && !rest.length)
    return Promise.reject(
      new Error(
        `until: ${arg} is passed as the argument of the function and the wait would end after 15 s: write until(page, fn, null, ${arg}) for a timeout, or until(page, fn, ${arg}, 15000) when the function takes it`,
      ),
    );
  const [timeout = 15000] = rest;
  return standing.has(page)
    ? untilStanding(page, fn, arg, timeout)
    : page.waitForFunction(fn, arg, { timeout: timeout * SLACK, polling: 50 }).then(
        (h) => h.jsonValue(),
        () => null,
      );
}
async function untilStanding(page, fn, arg, timeout) {
  const look = () =>
    page.evaluate(fn, arg).then(
      (value) => value && { value },
      (fault) => ({ fault }),
    );
  const seen = await untilNode(look, timeout, 50);
  if (seen && !seen.fault) return seen.value;
  throw new Error(`until: no answer on a seeded page, whose frames only untilSeeded runs${seen ? ` (${seen.fault.message})` : ""}`);
}
async function refuseStill(page, what) {
  if (await page.evaluate(() => window.__seed?.standsStill()))
    throw new Error(`${what}: this seeded page stands still, so no sim time passes: run frames with __seed.run(frames) or __seed.during(promise) in the page`);
}
/** Waits for `seconds` of sim time, not wall time, so a busy machine waits longer. Throws when the sim stalls. */
export async function simWait(page, seconds) {
  const [t0, target] = await page.evaluate(
    (s) => [window.__levi.simClock.ticks, window.__levi.simClock.ticks + Math.ceil(s / window.__levi.simClock.dt - 1e-9)],
    seconds,
  );
  await refuseStill(page, "simWait");
  if (!(await until(page, (t) => window.__levi.simClock.ticks >= t, target, 5000 + seconds * 2000))) throw new Error(await stalled(page, t0, seconds));
  return true;
}
const stalled = async (page, t0, seconds) => {
  const ran = await page.evaluate((t0) => (window.__levi.simClock.ticks - t0) * window.__levi.simClock.dt, t0).catch(() => null);
  return `the sim stalled: ${ran === null ? "the page is gone" : `${ran.toFixed(2)} of ${seconds} sim s ran`} (paused, or the machine cannot keep up)`;
};
/** until() with its limit in sim time; the wall-clock limit is only a backstop and throws. */
export const untilSim = async (page, fn, arg, seconds) => {
  const t0 = await page.evaluate(() => window.__levi.simClock.ticks);
  await refuseStill(page, "untilSim");
  // Put together here, not in the page: the page's content security policy allows no eval.
  const poll = new Function(`return ({ arg, t0, n }) => {
      let v;
      try {
        v = (${fn})(arg);
      } catch (e) {
        return { err: String(e?.stack ?? e) };
      }
      if (v) return { v };
      return (window.__levi.simClock.ticks - t0) * window.__levi.simClock.dt > n ? { v: null } : false;
    }`)();
  const r = await until(page, poll, { arg, t0, n: seconds }, 5000 + seconds * 2000);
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

// KeyT needs a trusted event, so it and chords and text fields use Playwright's own press
const TAPPABLE = /^(Key[A-SU-Z]|Digit\d|Space|Tab|Escape|Enter|Arrow(Up|Down|Left|Right)|Backquote)$/;
const KEY_NAMES = { Space: " ", Tab: "Tab", Escape: "Escape", Enter: "Enter" };

/** Sends keydown and keyup in one task: Playwright's own press can stretch into a hold on a slow software-WebGL frame. */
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
          // a focused button, link or field needs the browser's own key handling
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
 * A locked pointer sends every mouse event to the canvas, so free it before clicking a button. The game itself lets go of
 * it, as when a panel opens: one lost in any other way counts as Esc, which closes what is open or brings up the menu.
 */
function releasePointerForClicks(page) {
  if (page.__releasePointer) return page;
  page.__releasePointer = true;
  const real = page.click.bind(page);
  page.click = async (selector, options) => {
    const freed = await page
      .evaluate(() => {
        if (!document.pointerLockElement) return false;
        const menu = window.__levi?.gameMenu;
        if (menu?.freeMouse) menu.freeMouse();
        else document.exitPointerLock();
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
/** Builds the chunk meshes up front: building them over the first ~20 s starves the sim on software WebGL. Not for the measuring tools. */
export const buildChunks = (page) => page.evaluate(() => window.__levi?.world?.buildDeferred?.()).catch(() => {});
/** Seeds a saved character so the title offers "Play as" at once; a test about the creator does not call it. */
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
  const plate = document.querySelector(".hud-tl"); // phones fold the clock away, not the plate it is on
  if (!c?.textContent || plate.offsetParent === null) return false;
  // a page opened as a player opens it, without debug, has no __levi
  return !location.search.includes("debug") || !!window.__levi?.state?.player;
};
export async function skipIntro(page, { timeoutMs = 45000 * SLACK, synthetic = false } = {}) {
  const t0 = Date.now();
  while (!(await page.evaluate(hudLive))) {
    if (Date.now() - t0 > timeoutMs) return false;
    // the intro skips only while the key is held down
    if (synthetic) await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" })));
    else await page.keyboard.down("Space");
    await page.waitForFunction(hudLive, null, { timeout: 2500 * SLACK, polling: 50 }).catch(() => {});
    if (synthetic) await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" })));
    else await page.keyboard.up("Space");
  }
  await page.waitForTimeout(300);
  return true;
}
export async function enterGame(page, timeoutMs = 45000 * SLACK) {
  await startNew(page);
  if (!(await skipIntro(page, { timeoutMs }))) throw new Error("enterGame: HUD never came up");
}
/**
 * Puts one open player on a slow, uneven line: every message either way waits `delay` ms plus up to `jitter`, and about
 * every `everyMs` the line stands still for about `stallMs`. With `secondBatchMs`, what was sent in the last `oldMs` of a
 * stall comes that much after the rest. Order is kept. `null` makes the line good again. Only the game socket is slowed, and
 * only against a local server. The first call on a page reloads it (the socket has to be made anew), so call it before
 * setting the player up.
 */
export async function slowLine(page, line) {
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(`${page.url()}/`)) throw new Error("slowLine: only against a local server");
  const first = !slowLines.has(page);
  const state = slowLines.get(page) ?? {};
  state.line = line;
  slowLines.set(page, state);
  if (!first) return;
  await page.routeWebSocket(/\/api\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage(delayed(state, (m) => server.send(m)));
    server.onMessage(delayed(state, (m) => ws.send(m)));
  });
  await page.reload();
  await resumeGame(page, { online: true });
}
const slowLines = new WeakMap();

/**
 * Makes a page stand still, as a frozen page or one long frame does: no frame runs, but messages still arrive and are handled.
 * `false` runs the frames that were kept. On return the last frame before the pause is over.
 * Not a hidden tab: `document.hidden` stays false, and the game's ticker for hidden tabs does not run.
 */
export const standStill = (page, on) =>
  page.evaluate(async (still) => {
    if (window.__seed) throw new Error("standStill: a seeded page stands still by itself between __seed.run calls");
    if (!window.__standStill) {
      const raf = window.requestAnimationFrame.bind(window);
      const caf = window.cancelAnimationFrame.bind(window);
      const kept = new Map();
      const released = new Map();
      let held = false;
      let id = 0;
      window.requestAnimationFrame = (f) => (held ? (kept.set(--id, f), id) : raf(f));
      window.cancelAnimationFrame = (n) => void (kept.delete(n) || caf(released.get(n) ?? n));
      window.__standStill = async (v) => {
        held = v;
        if (v) return new Promise((done) => raf(done));
        released.clear();
        for (const [n, f] of kept) released.set(n, raf(f));
        kept.clear();
      };
    }
    await window.__standStill(still);
  }, on);
function delayed(state, send) {
  let last = 0;
  let stallEnd = 0;
  let nextStall = 0;
  const waiting = [];
  return (message) => {
    const { delay = 0, jitter = 0, stallMs = 0, everyMs = 8000, secondBatchMs = 0, oldMs = 0 } = state.line ?? {};
    const now = Date.now();
    if (stallMs && now > nextStall) {
      if (nextStall) stallEnd = now + stallMs * (0.5 + Math.random());
      nextStall = now + everyMs * (0.6 + Math.random() * 0.8);
    }
    const opens = now > stallEnd - oldMs ? stallEnd + secondBatchMs : stallEnd;
    last = Math.max(last, opens, now + delay + Math.random() * jitter);
    waiting.push(message);
    // the oldest goes, whichever timer fires: timers due together do not fire in the order they were set
    setTimeout(() => send(waiting.shift()), last - now);
  };
}

/** Back into the game after page.reload(), as the character already made there (enterGame would make a new one). */
export async function resumeGame(page, { online = false, timeoutMs = 45000 * SLACK } = {}) {
  if (online && !page.url().includes("debug")) throw new Error("resumeGame: only a page with debug in its address tells when it is online");
  await waitTitle(page);
  await page.click(".pf-acts [data-k=play]");
  if (!(await skipIntro(page, { timeoutMs }))) throw new Error("resumeGame: HUD never came up");
  if (online) await page.waitForFunction(() => window.__leviNet?.client.status === "online", null, { timeout: 30000 * SLACK, polling: 50 });
  return page;
}
/** Reloads an open player's page and plays on as the same character; on a page with debug in its address it also waits until the player is online again (`online: false` for a build served without a server). */
export async function reloadPlayer(page, { online = page.url().includes("debug") } = {}) {
  await page.reload();
  return resumeGame(page, { online });
}
/** A waiting ski class, or another player's skier or walker, only appears out of view: turns the camera round for a moment, then back. Stand at least 12 m from the spot, or the turned camera still sees it. */
export async function lookAway(page, seconds = 1.5) {
  const turn = (by) =>
    page.evaluate((a) => {
      window.__levi.rig.yaw += a;
    }, by);
  await turn(Math.PI);
  await simWait(page, seconds);
  await turn(-Math.PI);
}
/** Moves the player and waits until they stand within `within` m of the point. Throws with where they are and what E offers when they do not arrive. */
export async function teleport(page, { x, z, yaw }, { within = 1, timeout = 5000 } = {}) {
  await page.evaluate(
    (to) => {
      window.__levi.commands.push({ type: "teleport", ...to });
      if (to.yaw !== undefined) window.__levi.rig.yaw = to.yaw;
    },
    yaw === undefined ? { x, z } : { x, z, yaw },
  );
  const there = ([x, z, within]) => {
    const p = window.__levi.state.player;
    return Math.hypot(p.x - x, p.z - z) < within;
  };
  if (await until(page, there, [x, z, within], timeout)) return;
  const now = await page.evaluate(() => {
    const { state } = window.__levi;
    const { x, z, mode } = state.player;
    return { x, z, mode, room: state.interior?.id, offered: window.__leviAction().offered, near: window.__leviTargets().map((t) => t.id) };
  });
  throw new Error(
    `teleport: the player is ${Math.hypot(now.x - x, now.z - z).toFixed(1)} m from ${x.toFixed(1)}, ${z.toFixed(1)}: at ${now.x.toFixed(1)}, ${now.z.toFixed(1)} (${now.mode}${now.room ? ` in ${now.room}` : ""}), E offers ${now.offered ?? "nothing"} (in reach: ${now.near.join(", ") || "nothing"})`,
  );
}

/** Teleports to the door of any room (a venue, a cabin, the meeting room) and goes in. Throws, saying why, when the player did not get in. */
export async function enterRoom(page, id) {
  let result;
  // the game gives up on a door after 450 ms, which one slow software-WebGL frame can use up, so a shut door gets a second try
  for (let i = 0; i < 2; i++) {
    result = await page.evaluate((id) => window.__levi.setup.interior(id), id);
    if (result === true || !/door would not open/.test(result)) break;
  }
  if (result !== true) throw new Error(`enterRoom ${id}: ${result}`);
  await sleep(600);
}

/**
 * Presses E and returns the id of the action that ran, also when the prompt has faded. With `want`, waits for that
 * action to be the one E would run and throws, without pressing, naming the one offered instead.
 */
export async function pressAction(page, want = null, { timeout = 5000 } = {}) {
  if (want) await until(page, (id) => window.__leviAction().offered === id, want, timeout);
  const before = await page.evaluate(() => {
    const { choice, phone } = window.__levi;
    const menu = choice?.isOpen ? `the menu "${choice.title}"` : phone?.isOpen ? "the phone" : null;
    return { ...window.__leviAction(), near: window.__leviTargets().map((t) => t.id), menu };
  });
  // an open menu takes the key, while the prompt line still offers the action
  const offered = `E offers ${before.offered ?? "nothing"} (in reach: ${before.near.join(", ") || "nothing"})${before.menu ? ` and ${before.menu} is open` : ""}`;
  if (want && before.offered !== want) throw new Error(`pressAction: wanted ${want}, but ${offered}`);
  await page.keyboard.press("KeyE", { delay: 90 }); // a quest giver's menu does not stay open after an instant press
  const ran = await until(page, (n) => window.__leviAction().runs > n && window.__leviAction().ran, before.runs, timeout);
  if (!ran) throw new Error(`pressAction: E ran no action; before the press ${offered}`);
  if (want && ran !== want) throw new Error(`pressAction: wanted ${want}, but ${ran} ran`);
  // the lift action runs during a storm too and only says no on screen
  const storm = ran === "lift" && (await page.evaluate(() => window.__levi.events.rules.active(window.__levi.state.time, "storm")));
  if (storm)
    throw new Error(
      `pressAction: the storm "${storm.title}" holds the lifts; move the clock with lib.worldTogether(players, 20 * 60), or keep the time of day with lib.holdOffHappenings(page) on each page`,
    );
  return ran;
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
/** Tests run with a neutral season and no weather unless they pass their own date=, season= or wx=. */
export const neutralQuery = (query = "") => (/(^|[?&])(date|season)=/.test(query) ? "" : "&season=off") + (/(^|[?&])wx=/.test(query) ? "" : "&wx=calm");
export const debugQuery = (query = "") => (query && !/^[?&]/.test(query) ? `&${query}` : query.replace(/^\?/, "&"));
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
export async function skipRideFilm(page) {
  if (!(await page.evaluate(() => !!window.__levi.roadride?.active))) return;
  await page.waitForTimeout(800);
  await page.keyboard.down("Space");
  await page.waitForFunction(() => !window.__levi.roadride?.active, null, { timeout: 20000 * SLACK, polling: 50 }).catch(() => {});
  await page.keyboard.up("Space");
  await page.waitForTimeout(500);
}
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
  const out = await until(
    page,
    () => !window.__levi.state.interior && window.__levi.state.player.mode === "walk" && !!window.__levi.state.airport?.ride,
    null,
    15000 * SLACK,
  );
  await skipRideFilm(page);
  return out;
}
/** Software WebGL spends ~90% of a frame drawing, which starves clicks: draws only the frames asked for (helpers/holdDraws.mjs). */
export async function suppressDraws(page) {
  if (SOFTWARE) await page.addInitScript(holdDraws);
}
/** A start that fails prints the page's own errors: a feature that cannot mount only shows as a click that timed out. */
export function tellingPageErrors(start) {
  return async (page, options) => {
    const errors = [];
    const onError = (e) => errors.push(e.message);
    const onConsole = (m) => m.type() === "error" && errors.push(m.text());
    page.on("pageerror", onError);
    page.on("console", onConsole);
    try {
      return await start(page, options);
    } catch (e) {
      const shown = [...new Set(errors)].slice(0, 8);
      console.log(shown.length ? `${start.name} failed; errors on the page:\n  ${shown.join("\n  ")}` : `${start.name} failed; no errors on the page`);
      throw e;
    } finally {
      page.off("pageerror", onError);
      page.off("console", onConsole);
    }
  };
}
// Runs in the page before the game. A step's worldTo moves the page's clock, and a reload would lose it: the game reads
// __leviClock before the room is joined, so it gets the offset back as it is made.
function keepClock() {
  let clock;
  Object.defineProperty(window, "__leviClock", {
    configurable: true,
    enumerable: true,
    get: () => clock,
    set(made) {
      clock = made;
      let offset = Number(sessionStorage.getItem("e2e-clock-offset") ?? 0);
      Object.defineProperty(made, "debugOffsetMs", {
        configurable: true,
        enumerable: true,
        get: () => offset,
        set: (ms) => {
          offset = ms;
          sessionStorage.setItem("e2e-clock-offset", ms);
        },
      });
    },
  });
}

/** Like boot() for ad-hoc flow checks on software WebGL: no chunk build, only shot() frames drawn, so clicks do not time out. */
export const startQuiet = tellingPageErrors(async function startQuiet(page, { query = "", online = false, airport = false } = {}) {
  query = debugQuery(query);
  page.setDefaultTimeout(120000 * SLOW);
  await page.addInitScript(keepClock);
  await page.addInitScript(() => {
    try {
      localStorage.setItem("levi.airport.played", "1");
    } catch {}
  });
  await suppressDraws(page);
  if (SOFTWARE && process.env.E2E_POINTER_LOCK !== "real") await page.addInitScript(fakePointerLock);
  await page.goto(`${BASE}/?debug${query}${neutralQuery(query)}`);
  await waitTitle(page);
  await enterGame(page);
  if (!airport && (await inAirport(page)) && !(await leaveAirport(page))) throw new Error("startQuiet: could not leave the airport hall");
  if (online) await page.waitForFunction(() => window.__leviNet?.client.status === "online", null, { timeout: 30000 * SLACK, polling: 50 });
  return page;
});
export const boot = tellingPageErrors(async function boot(page, { query = "", online = false, seed = false, airport = false } = {}) {
  query = debugQuery(query);
  await page.addInitScript(() => {
    try {
      localStorage.setItem("levi.airport.played", "1");
    } catch {}
  });
  if (seed) await seedCharacter(page);
  await page.goto(`${BASE}/?debug${airport ? "" : "&noairport"}${query}${neutralQuery(query)}`);
  await waitTitle(page);
  await buildChunks(page);
  if (!said) {
    said = true;
    console.log("webgl:", await webglRenderer(page));
  }
  await enterGame(page);
  if (!airport && (await inAirport(page)) && !(await leaveAirport(page))) throw new Error("boot: could not leave the airport hall");
  if (online) await page.waitForFunction(() => window.__leviNet?.client.status === "online", null, { timeout: 30000 * SLACK, polling: 50 });
  return page;
});
export const sharedClock = (page, timeout = 30000) =>
  page.waitForFunction(() => window.__leviNet?.client.status === "online" && window.__leviClock.shared && !!window.__levi.state.clockShared, null, {
    timeout: timeout * SLACK,
    polling: 50,
  });
function refuseHours(minutes) {
  if (!Number.isFinite(minutes))
    throw new Error(`the clock is set in minutes from midnight, got ${typeof minutes === "object" ? JSON.stringify(minutes) : minutes}: 18:00 is 18 * 60`);
  if (minutes > 0 && minutes < 24) throw new Error(`the clock is set in minutes from midnight, got ${minutes}: 18:00 is 18 * 60, and 00:18 is 24 * 60 + 18`);
}

/**
 * Runs in the page: the clock that the game reads, "room" or "own". Null while that is about to change: a page that dropped or has just
 * rejoined keeps `clockShared`, but reads the room's clock again only at its first frame online.
 */
const clockRead = () => {
  const client = window.__leviNet?.client;
  const online = client?.status === "online";
  if (!window.__levi.state.clockShared) return "own";
  if (online && window.__leviClock.shared) return "room";
  return online || client?.trying ? null : "own";
};
async function onRoomClock(page) {
  let read = await page.evaluate(clockRead);
  if (!read && standing.has(page)) await page.evaluate(() => window.__seed.run(1));
  read ??= await until(page, clockRead, null, 30000);
  if (!read) throw new Error("the page lost its connection and was not back on the room's clock within 30 s: a time set now would be taken back");
  return read === "room";
}
async function sharesClock(page) {
  if (await onRoomClock(page)) return true;
  const status = () => page.evaluate(() => window.__leviNet?.client.status);
  const still = standing.has(page);
  if ((await status()) === "connecting") {
    if (still) await untilNode(async () => (await status()) !== "connecting", 10000);
    else await until(page, () => window.__leviNet.client.status !== "connecting", null, 10000);
  }
  if ((await status()) !== "online") return onRoomClock(page);
  if (still) {
    await page.evaluate(() => window.__seed.run(1));
    return onRoomClock(page);
  }
  await sharedClock(page);
  return true;
}
/** Runs in the page: moves its clock on to `m` and returns its offset. Without a room to follow, the game's own time is set instead. */
const clockTo = ({ m, shared }) => {
  const s = window.__levi.state,
    c = window.__leviClock;
  const ahead = (((m - (s.time % 1440)) % 1440) + 1440) % 1440;
  if (shared) c.debugOffsetMs += (ahead * 1000) / c.timeScale;
  else s.time += ahead;
  return c.debugOffsetMs;
};
async function clockReached(page, minutes) {
  if (standing.has(page)) await page.evaluate(() => window.__seed.run(2));
  if (!(await until(page, (m) => ((((window.__levi.state.time % 1440) - m) % 1440) + 1440) % 1440 < 30, minutes, 10000)))
    throw new Error(`the game's time did not follow the clock to ${minutes} minutes from midnight within 10 s: is the page paused or hidden?`);
  return true;
}

/** Moves the page's clock on to `minutes` from midnight, online or offline; throws when the game's time does not follow. */
export async function worldTo(page, minutes) {
  refuseHours(minutes);
  const shared = await sharesClock(page);
  await page.evaluate(clockTo, { m: minutes, shared });
  return clockReached(page, minutes);
}

/**
 * worldTo for several players: one offset, worked out on the first page online and set on all, so they stay together.
 * Returns it; `worldTogether([page], null, offset)` gives it to a page that joined or reloaded. It is null when every page is offline.
 */
export async function worldTogether(pages, minutes, offset) {
  if (minutes != null || offset == null) refuseHours(minutes);
  const online = [];
  for (const page of pages) {
    if (await sharesClock(page)) online.push(page);
    else if (minutes == null) throw new Error("worldTogether: a page is offline, where the game reads no offset; give the minutes from midnight");
    else await page.evaluate(clockTo, { m: minutes, shared: false });
  }
  if (online.length) offset ??= await online[0].evaluate(clockTo, { m: minutes, shared: true });
  await Promise.all(online.map((page) => page.evaluate((ms) => (window.__leviClock.debugOffsetMs = ms), offset)));
  if (minutes != null) for (const page of pages) await clockReached(page, minutes);
  return offset ?? null;
}

/**
 * Puts everybody `before` game minutes (two real seconds each) ahead of the next midnight and returns worldTogether's offset;
 * pages already that close stay where they are.
 */
export async function beforeMidnight(pages, before = 16) {
  if (!(before > 0 && before <= 120)) throw new Error(`beforeMidnight: wanted 1 to 120 game minutes before midnight, got ${before}`);
  const at = 1440 - before;
  const times = [];
  for (const page of pages) {
    await sharesClock(page);
    times.push(await page.evaluate(() => window.__levi.state.time % 1440));
  }
  const past = times.filter((t) => t >= at);
  if (past.length === times.length) return pages[0].evaluate(() => window.__leviClock.debugOffsetMs);
  // a minute on: that page's clock runs on meanwhile, and a time even a little behind it is a whole day ahead
  if (past.length) return worldTogether(pages, Math.max(...past) + 1);
  // the game reads a room time up to an hour behind its own as a step back, to the evening before: go by noon
  if (times.some((t) => (at - t + 1440) % 1440 > 1320)) await worldTogether(pages, 12 * 60);
  return worldTogether(pages, at);
}

/** The season's date (as `?date=` takes it) on every page. */
export async function dateTogether(pages, date) {
  // the season follows the new date in the page's next frame, as a new object
  const read = await Promise.all(
    pages.map((page) =>
      page.evaluate((d) => {
        const ok = window.__leviSeason.setDate(d);
        window.__seasonBefore = window.__leviSeason.season;
        return ok;
      }, date),
    ),
  );
  if (read.includes(false)) throw new Error(`dateTogether: the season cannot read "${date}": use "2026-12-31", "2026-12-31T23:59" or "12-31T23" (no seconds)`);
  const there = await Promise.all(pages.map((page) => until(page, () => window.__leviSeason.season !== window.__seasonBefore, null, 5000)));
  if (there.some((reached) => !reached)) throw new Error(`dateTogether: the season did not follow to ${date} within 5 s: is the page paused or hidden?`);
}

// the world's schedule follows the real time of the run: a storm holds the lifts, and it bends the weather for a minute after it ends
export const holdOffHappenings = (page, kinds = ["storm"]) =>
  page.evaluate((held) => {
    const { rules } = window.__levi.events;
    const around = rules.around.bind(rules);
    rules.around = (now) => around(now).filter((h) => !held.includes(h.kind));
  }, kinds);

export const visibleCentre = (page, selector) =>
  page.evaluate((s) => {
    const e = [...document.querySelectorAll(s)].find((q) => q.getBoundingClientRect().width > 0 && getComputedStyle(q).display !== "none");
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);

// WebKit has no CDP touch input, so the page makes the pointer and touch events, and the click that a still finger ends in
export function syntheticFinger([type, id, p]) {
  const POINTER_BASE = 1000;
  if (!window.__e2eFingers) {
    window.__e2eFingers = new Map();
    // WebKit throws for a pointer it did not make itself
    for (const name of ["setPointerCapture", "releasePointerCapture"]) {
      const real = Element.prototype[name];
      Element.prototype[name] = function (pointer) {
        if (pointer < POINTER_BASE) real.call(this, pointer);
      };
    }
  }
  const fingers = window.__e2eFingers;
  if (type === "touchStart") {
    fingers.set(id, { target: document.elementFromPoint(p.x, p.y) ?? document.body, x0: p.x, y0: p.y, alone: true });
    if (fingers.size > 1) for (const f of fingers.values()) f.alone = false;
  }
  const finger = fingers.get(id);
  Object.assign(finger, { x: p.x, y: p.y });
  // WebKit refuses new Touch(), so these are plain objects on a plain event
  const touch = ([identifier, f]) => ({ identifier, target: f.target, clientX: f.x, clientY: f.y, pageX: f.x + scrollX, pageY: f.y + scrollY });
  const list = (touches) => Object.assign(touches, { item: (i) => touches[i] ?? null });
  const at = { bubbles: true, cancelable: true, composed: true, clientX: p.x, clientY: p.y };
  finger.target.dispatchEvent(
    new PointerEvent({ touchStart: "pointerdown", touchMove: "pointermove", touchEnd: "pointerup" }[type], {
      ...at,
      pointerId: POINTER_BASE + id,
      pointerType: "touch",
      isPrimary: finger.alone,
      button: type === "touchMove" ? -1 : 0,
      buttons: type === "touchEnd" ? 0 : 1,
    }),
  );
  const changed = touch([id, finger]);
  if (type === "touchEnd") fingers.delete(id);
  const down = [...fingers];
  const event = Object.defineProperties(new Event(type.toLowerCase(), { bubbles: true, cancelable: true, composed: true }), {
    changedTouches: { value: list([changed]) },
    touches: { value: list(down.map(touch)) },
    targetTouches: { value: list(down.filter(([, f]) => f.target === finger.target).map(touch)) },
  });
  const plain = finger.target.dispatchEvent(event);
  if (type === "touchStart") finger.held = !plain;
  if (type === "touchEnd" && plain && !finger.held && finger.alone && !finger.target.closest(":disabled") && Math.hypot(p.x - finger.x0, p.y - finger.y0) < 10)
    // an event, since a tap on an icon lands on an svg, which has no click()
    finger.target.dispatchEvent(new MouseEvent("click", at));
}

// each event names one finger only: a finger left out of a touchMove stays down, and a touchEnd lifts just the one it names
export async function touchHands(page) {
  const webkit = page.context().browser().browserType().name() === "webkit";
  const cdp = webkit ? null : await page.context().newCDPSession(page);
  const fingers = new Map();
  const spot = async (at) => {
    const p = typeof at === "string" ? await visibleCentre(page, at) : at;
    if (!p) throw new Error(`nothing to touch at ${at}`);
    return { x: p.x, y: p.y };
  };
  const send = (type, id, p) =>
    webkit
      ? page.evaluate(syntheticFinger, [type, id, p])
      : cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ ...p, id, radiusX: 8, radiusY: 8, force: 1 }] });
  const hands = {
    async down(id, at) {
      const p = await spot(at);
      const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= height)
        throw new Error(`${typeof at === "string" ? at : "the finger"} is off the screen, at ${Math.round(p.x)}, ${Math.round(p.y)} of ${width}x${height}`);
      fingers.set(id, p);
      await send("touchStart", id, p);
    },
    async move(id, to) {
      if (!fingers.has(id)) throw new Error(`finger ${id} is not down`);
      const p = await spot(to);
      fingers.set(id, p);
      await send("touchMove", id, p);
    },
    async up(id) {
      if (!fingers.has(id)) throw new Error(`finger ${id} is not down`);
      await send("touchEnd", id, fingers.get(id));
      fingers.delete(id);
    },
    async tap(at, { id = 9, ms = 80 } = {}) {
      await hands.down(id, at);
      await sleep(ms);
      await hands.up(id);
    },
    // two pages on software WebGL deliver the second tap about 2 s late, so the page's clock is held and moved by hand
    async doubleTap(at, { gap = 150, id = 9 } = {}) {
      const p = await spot(at);
      await page.evaluate(() => {
        const own = Object.getOwnPropertyDescriptor(performance, "now");
        const real = performance.now.bind(performance);
        const clock = { at: real() };
        performance.now = () => clock.at;
        clock.pass = (ms) => (clock.at += ms);
        clock.ahead = () => clock.at - real();
        clock.release = () => {
          if (own) Object.defineProperty(performance, "now", own);
          else delete performance.now;
        };
        window.__heldClock = clock;
      });
      try {
        await hands.tap(p, { id });
        await page.evaluate((ms) => window.__heldClock.pass(ms), gap);
        await hands.tap(p, { id });
      } finally {
        // released early, the page's clock would run backwards
        await sleep(Math.max(0, await page.evaluate(() => window.__heldClock.ahead())));
        await page.evaluate(() => window.__heldClock.release());
      }
    },
  };
  return hands;
}

// the shared world clock only runs online; a build served without the Worker reads its own
/** `time` is "HH:MM" or minutes from midnight. */
export async function setClock(page, time) {
  if (typeof time === "number") refuseHours(time);
  const [h, m = 0] = typeof time === "number" ? [0, time] : String(time).split(":").map(Number);
  if (!Number.isFinite(h * 60 + m)) throw new Error(`setClock: wanted "HH:MM" or minutes from midnight, got ${JSON.stringify(time)}`);
  if (await sharesClock(page)) await worldTo(page, 24 * 60 + h * 60 + m);
  else await page.evaluate((t) => (window.__levi.state.time = t), h * 60 + m);
}
