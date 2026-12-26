// Frame times only mean something on a real GPU (macOS), so it stops on software WebGL; --software lets it run there for memory and pictures.
// For a second build, serve it too: npx vite preview --outDir <dir> --host 127.0.0.1 --port <other> --strictPort --bypass-lock
// node tests/e2e/render-bench.mjs <base url> <out dir> <label> [--tier high|medium|low] [--phone] [--date MM-DD] [--time HH:MM] [--seconds 5] [--at "square;front;summit;x/z"] [--venue "v39;v12:bar"] [--headed]
//   [--style painted|kunta|today] ("today" is no style) [--dpr 2] the screen's pixel ratio (a MacBook has 2); each stop reports the ratio and size drawn, which the tier limits
//   --at also takes "ski" (or "ski:<piste id>") and, as the last stop, "drive" (or "drive:<road name>"): measured while moving, with the metres covered in movedM
//   --venue <id>[:<point>] measures inside a room, just inside the door or at the first point of that kind (bar, stage); --at and --venue are visited in the order given and may be repeated
//   a standing stop of either kind takes its camera after it: square,<yaw>,<dist>,<pitch>
//   --seed 1 draws the same scene every run (offline, standing stops only), so two builds differ only by their code; its frames are 1/60 s of game time each, and --seconds counts 60 of them
//   --aurora holds strong northern lights in a clear sky at 22:00 (or a dark --time) and turns the camera north and up at them (standing stops only); each stop reports their strength, 0 to 1
//   Each stop lists under "shaders" (not on software WebGL without --shaders) those built during it, the thing that asked for each and, once the measuring has begun, the length of that frame; on a ski run that is a fault (exit 1), except for shadows and phones
//   --shaders leaves out the drawing, so that check works without a graphics card (frame times mean nothing then): --shaders --at ski --style kunta --seconds 45
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, devices } from "playwright";
import { readStops, stopsFault } from "./helpers/benchStops.mjs";
import { liftGameLimits, NO_DISPLAY_LIMIT } from "./helpers/frameLimits.mjs";
import * as play from "./helpers/play.mjs";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
import { lateShaders, leaveOutDraws, watchShaders } from "./helpers/shaderWatch.mjs";
import { enterSeeded, readSeed, seedPage, settleShade, untilSeeded } from "./helpers/seededTrip.mjs";
import { doorFadeOver, enterVenue, leaveVenue } from "./helpers/venueStop.mjs";
import { GPU_ARGS, SOFTWARE, enterGame, neutralQuery, realErrors, setClock, suppressDraws, waitTitle, watchErrors, webglRenderer, until } from "./lib.mjs";
import { checkStyle as checkStyleId } from "./look-styles.mjs";

const a = process.argv.slice(2);
const [base, out, label] = a;
if (!base || !out || !label) {
  console.error(
    "usage: node tests/e2e/render-bench.mjs <base url> <out dir> <label> [--tier t] [--phone] [--date MM-DD] [--time HH:MM] [--seconds n] [--at stops] [--venue rooms] [--style id] [--dpr n] [--seed n] [--aurora] [--headed] [--software] [--shaders]",
  );
  process.exit(2);
}
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const has = (k) => a.includes(`--${k}`);
const tier = opt("tier", "high");
const phone = has("phone");
const undrawn = has("shaders");
const held = SOFTWARE && !undrawn;
const seconds = Number(opt("seconds", 5));
const aurora = has("aurora");
const time = opt("time", aurora ? "22:00" : "");
let stops;
try {
  stops = readStops(a);
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const seed = readSeed(has("seed") ? (opt("seed") ?? "") : null);
const style = opt("style", "");
if (has("style")) checkStyleId(style);
const dpr = Number(opt("dpr", phone ? devices["iPhone 13 landscape"].deviceScaleFactor : 1));
const usageError = !(dpr > 0) ? "--dpr is a number above 0, e.g. --dpr 2" : stopsFault(stops, { seeded: seed !== null, aurora });
if (usageError) {
  console.error(usageError);
  process.exit(2);
}
fs.mkdirSync(out, { recursive: true });

// uncapped frames, so a frame's time is the work it took rather than the display's refresh
const args = [...GPU_ARGS, "--enable-precise-memory-info", "--js-flags=--expose-gc", ...NO_DISPLAY_LIMIT];
// --headed: some GPUs need a visible window to draw at full speed
const browser = await chromium.launch({ args, channel: "chromium", headless: !has("headed") });
const res = { label, tier, phone, ...(undrawn ? { undrawn } : {}), ...(seed === null ? {} : { seed }) };
// every console message of the page, for a run that never gets far enough to report anything else
const consoleLines = [];
const PISTE = "piste33513164";
const ROAD = "Leviraitti";
const LEAST_SPEED = 2;
// every seeded run measures the same frames; a software frame takes over a second, so there only a few
const SEEDED_FRAMES = seed === null ? null : held ? 12 : Math.ceil(seconds * 60);

const waitFor = seed === null ? until : untilSeeded;

// on software WebGL nothing works while every frame is drawn, so frames are drawn only while a stop is measured
const drawFrames = (page, on) => (held ? page.evaluate((n) => void (window.__e2eDraw = n), on ? Number.POSITIVE_INFINITY : 0) : null);

async function picture(page, file) {
  if (undrawn) return;
  if (held) {
    await page.evaluate(() => {
      window.__e2eDraw = 2;
      void window.__seed?.run(2);
    });
    await until(page, () => window.__e2eDraw === 0, null, 30000);
  }
  await page.screenshot({ path: file });
}

// runs in the page: the frame times of the next `ms`, or of `count` frames, and how far the player went in them
const sampleFrames = ({ ms, count }) =>
  new Promise((done, fail) => {
    const realNow = window.__seed?.realNow ?? (() => performance.now());
    const L = window.__levi;
    const mover = () => L.state.drive?.vehicles.find((v) => v.id === L.state.drive.current) ?? L.state.player;
    const dt = [];
    let last = null;
    let moved = 0;
    let { x, z } = mover();
    const t0 = realNow();
    window.__benchDrew = false;
    const built = window.__shadersBuilt;
    let seen = built.length;
    const f = () => {
      const n = realNow();
      if (window.__benchDrew) {
        if (last !== null) dt.push(n - last);
        for (; seen < built.length; seen++) built[seen].frameMs = +(n - (last ?? t0)).toFixed(1);
        last = n;
        window.__benchDrew = false;
        const m = mover();
        moved += Math.hypot(m.x - x, m.z - z);
        x = m.x;
        z = m.z;
      }
      if (n - t0 > ms + 60000 && !dt.length) return fail(new Error("the game drew no frames"));
      if (count ? dt.length < count : n - t0 < ms || !dt.length) return requestAnimationFrame(f);
      window.__seed?.pause();
      dt.sort((x, y) => x - y);
      const r = L.renderer.info.render;
      const canvas = L.renderer.domElement;
      done({
        frames: dt.length,
        medianMs: +dt[dt.length >> 1].toFixed(2),
        p90Ms: +dt[Math.floor(dt.length * 0.9)].toFixed(2),
        p95Ms: +dt[Math.floor(dt.length * 0.95)].toFixed(2),
        worstMs: +dt[dt.length - 1].toFixed(2),
        over16_7Pct: +((100 * dt.filter((d) => d > 16.7).length) / dt.length).toFixed(1),
        calls: r.calls ?? r.drawCalls,
        triangles: r.triangles,
        drawnRatio: L.renderer.getPixelRatio(),
        drawnSize: `${canvas.width}x${canvas.height}`,
        movedM: +moved.toFixed(1),
        seconds: (n - t0) / 1000,
      });
    };
    requestAnimationFrame(f);
    void window.__seed?.run(Number.POSITIVE_INFINITY);
  });

async function auroraNow(page) {
  if (!aurora) return {};
  const strength = await page.evaluate(() => window.__leviWeather.aurora);
  if (strength < 0.5) throw new Error(`the northern lights are only ${strength.toFixed(2)} strong at ${time}: give a dark --time`);
  return { aurora: +strength.toFixed(2) };
}

async function measure(page) {
  const before = os.loadavg()[0];
  const { seconds: took, ...perf } = await page.evaluate(sampleFrames, { ms: seconds * 1000, count: SEEDED_FRAMES });
  return { took, perf: { ...(await auroraNow(page)), loadAvg: +Math.max(before, os.loadavg()[0]).toFixed(1), ...perf } };
}

const forgetShaders = (page) => page.evaluate(() => void (window.__shadersBuilt.length = 0));
// a run that holds its frames back builds nothing ahead, so its list would name everything in sight
const shadersBuilt = (page) => (held ? undefined : page.evaluate(() => window.__shadersBuilt));

async function startMoving(page, kind, id) {
  if (kind === "ski") {
    const line = await play.startRun(page, id ?? PISTE);
    return (options) => play.ski(page, line, options);
  }
  const line = await play.roadLine(page, id ?? ROAD);
  await play.takeCar(page, { near: { x: line[0][0], z: line[0][1] }, clean: true });
  await page.evaluate(([[x, z], [nx, nz]]) => {
    const { drive } = window.__levi.state;
    Object.assign(
      drive.vehicles.find((v) => v.id === drive.current),
      { x, z, yaw: Math.atan2(-(nx - x), -(nz - z)) },
    );
  }, line);
  return (options) => play.drive(page, line, options);
}

async function measureMoving(page, kind, id, shot) {
  const go = await startMoving(page, kind, id);
  await page.evaluate(() => void (window.__benchDone = false));
  await forgetShaders(page);
  const trip = go({ max: seconds + 240, cond: () => window.__benchDone });
  const work = async () => {
    const fast = () => {
      const { player, drive } = window.__levi.state;
      const car = drive.vehicles.find((v) => v.id === drive.current);
      return Math.abs(car ? car.speed : player.speed) > 5;
    };
    if (!(await until(page, fast, null, 15000))) throw new Error(`${kind}: never got up to speed`);
    await page.waitForTimeout(2000);
    await drawFrames(page, true);
    const result = await measure(page);
    await drawFrames(page, false);
    return result;
  };
  const cutShort = trip.then(() => {
    throw new Error(`${kind}: reached the end before the measuring did: give fewer --seconds or a longer line`);
  });
  let measured;
  try {
    measured = await Promise.race([work(), cutShort]);
  } finally {
    cutShort.catch(() => {});
    await page.evaluate(() => void (window.__benchDone = true)).catch(() => {});
  }
  const { took, perf } = measured;
  const { falls } = await trip;
  const shaders = await shadersBuilt(page);
  // slow software frames also slow the game down, so there any movement will do
  if (perf.movedM < (SOFTWARE ? 0.5 : LEAST_SPEED * took)) throw new Error(`${kind}: the player moved only ${perf.movedM} m in ${took.toFixed(1)} s`);
  await picture(page, shot);
  return { ...perf, falls, shaders };
}

async function standOutdoors(page, stop) {
  // the northern lights stand in the north
  const { where, yaw = aurora ? "0" : "3.1", dist = "14", pitch = aurora ? "-0.25" : "0.1" } = stop;
  const p = await page.evaluate((w) => {
    const W = window.__levi.world;
    const spawn = (id) => W.features.spawns.find((s) => s.id === id);
    if (w === "square") {
      const [x, z] = W.stats?.square ?? W.square;
      return [x, z + 8];
    }
    if (w === "front") return [spawn("frontslope").x, spawn("frontslope").z];
    if (w === "summit") return [spawn("summit").x, spawn("summit").z];
    return w.split("/").map(Number);
  }, where);
  await page.evaluate(([x, z, yaw]) => window.__levi.commands.push({ type: "teleport", x, z, yaw }), [p[0], p[1], Number(yaw)]);
  await waitFor(page, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, p, 15000);
  await page.evaluate(
    ([yaw, dist, pitch]) => {
      const r = window.__levi.rig;
      Object.assign(r, { yaw, dist, pitch, autoFollow: false });
      r.snap();
    },
    [Number(yaw), Number(dist), Number(pitch)],
  );
}

async function standInside(page, { where, yaw, dist, pitch }, homeDist) {
  const entered = await enterVenue(page, where);
  if (entered !== true) throw new Error(`--venue ${where}: ${entered}`);
  await doorFadeOver(page, waitFor);
  await page.evaluate(
    ({ yaw, dist, pitch }) => {
      const { rig, state, commands } = window.__levi;
      if (yaw !== null) {
        commands.push({ type: "interiorWarp", x: state.interior.x, z: state.interior.z, yaw });
        rig.yaw = yaw;
      }
      if (pitch !== null) rig.pitch = pitch;
      Object.assign(rig, { dist, autoFollow: false });
      rig.snap();
    },
    { yaw: yaw === undefined ? null : Number(yaw), dist: Number(dist ?? homeDist), pitch: pitch === undefined ? null : Number(pitch) },
  );
}

const usedStyle = (page) => page.evaluate(() => document.documentElement.dataset.art ?? "today");
async function checkStyle(page) {
  res.style = await usedStyle(page);
  if (style && res.style !== style) throw new Error(`asked for the style ${style}, but the game shows ${res.style}`);
}

try {
  const ctx = await browser.newContext({
    ...(phone ? devices["iPhone 13 landscape"] : { viewport: { width: 1280, height: 720 } }),
    deviceScaleFactor: dpr,
  });
  await ctx.addInitScript((t) => localStorage.setItem("levisim.gfx", t), tier);
  // a skipped frame is not work
  await ctx.addInitScript(liftGameLimits);
  const page = watchErrors(await ctx.newPage());
  page.on("console", (m) => consoleLines.push(`${m.type()}: ${m.text().slice(0, 300)}`));
  page.on("pageerror", (e) => consoleLines.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.setDefaultTimeout(180000);
  res.gpu = await webglRenderer(page);
  if (/swiftshader|llvmpipe|softpipe|basic render|software|no webgl|unknown/i.test(res.gpu) && !has("software") && !undrawn)
    throw new Error(`no real graphics card (${res.gpu}): frame times would mean nothing. --software runs anyway, for memory and pictures`);
  if (SOFTWARE) await page.addInitScript(fakePointerLock);
  if (undrawn) await page.addInitScript(leaveOutDraws);
  else await suppressDraws(page);
  if (seed !== null) await seedPage(page, seed);
  const date = opt("date", "");
  // with --date the season runs live; without it the neutral season keeps runs comparable
  const q = `&noairport${date ? "&season=live" : ""}`;
  const t0 = Date.now();
  await page.goto(`${base.replace(/\/$/, "")}/?debug${q}${neutralQuery(q)}${style ? `&style=${style}` : ""}`);
  await waitTitle(page);
  res.titleMs = Date.now() - t0;
  await checkStyle(page);
  res.screenRatio = await page.evaluate(() => devicePixelRatio);
  const heap = () => page.evaluate(() => (globalThis.gc?.(), Math.round(performance.memory.usedJSHeapSize / 1048576)));
  res.titleHeapMB = await heap();
  if (seed === null) await enterGame(page);
  else if (!(await enterSeeded(page, { phone }))) throw new Error("the HUD never came up");
  res.inGameMs = Date.now() - t0;
  if (date) await page.evaluate((d) => window.__leviSeason.setDate(d), date);
  await page.evaluate((force) => (window.__leviWeather.force = force), { snow: 0, cloud: 0, ...(aurora ? { activity: 0.9 } : {}) });
  if (time) await setClock(page, time);
  // a frame counts only when the game drew to the screen in it
  await page.evaluate((held) => {
    const r = window.__levi.renderer;
    const render = r.render.bind(r);
    const gl = r.getContext();
    const pixel = new Uint8Array(4);
    r.render = (s, c) => {
      const drawn = render(s, c);
      if (r.getRenderTarget() === null) {
        window.__benchDrew = true;
        // software WebGL draws long after the call: unless each frame is waited for they pile up, and the next picture times out
        if (held && window.__e2eDraw > 0) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      }
      return drawn;
    };
  }, held);
  await page.evaluate(watchShaders);
  res.stops = [];
  const late = [];
  const home = await page.evaluate(() => {
    const { dist, pitch, autoFollow } = window.__levi.rig;
    return { dist, pitch, autoFollow };
  });
  for (const s of stops) {
    const { moving, id } = s;
    const shot = path.join(out, `${label}-${s.file}.png`);
    if (!(await leaveVenue(page, waitFor))) throw new Error(`could not leave the room before ${s.where}`);
    await doorFadeOver(page, waitFor);
    if (moving) {
      await page.evaluate((home) => Object.assign(window.__levi.rig, home), home);
      const measured = await measureMoving(page, moving, id, shot);
      res.stops.push({ where: s.where, ...(undrawn ? {} : { shot }), ...measured });
      // phones build nothing ahead, and neither does a run that holds its frames back
      if (moving === "ski" && !phone && !held) late.push(...lateShaders(measured.shaders));
      if (moving === "ski") await play.wearSkis(page, false);
      await checkStyle(page);
      continue;
    }
    await (s.venue ? standInside : standOutdoors)(page, s, home.dist);
    if (seed === null) await page.waitForTimeout(3000);
    else {
      await page.evaluate(() => window.__seed.run(180));
      await settleShade(page);
    }
    await forgetShaders(page);
    await drawFrames(page, true);
    const { movedM, ...perf } = (await measure(page)).perf;
    await drawFrames(page, false);
    const shaders = await shadersBuilt(page);
    await picture(page, shot);
    res.stops.push({ where: s.where, ...(undrawn ? {} : { shot }), ...perf, shaders });
    await checkStyle(page);
  }
  res.gameHeapMB = await heap();
  if (late.length) {
    res.error = `built during the ski run, not ahead of it: ${late.map((b) => `${b.material} for ${b.thing}`).join("; ")}`;
    process.exitCode = 1;
  }
  // without a game server every API call fails with 502
  res.errors = realErrors(page, /the server responded with a status of 502/)
    .slice(0, 8)
    .map((e) => e.slice(0, 240));
} catch (e) {
  res.error = String(e).split("\n")[0].slice(0, 300);
  process.exitCode = 1;
  res.console = consoleLines.filter((l) => !/^(debug|log): \[wrangler/.test(l)).slice(-25);
} finally {
  await browser.close();
}
console.log(JSON.stringify(res));
