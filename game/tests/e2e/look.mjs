// Look script: screenshots and frame measurements at one or more places, in one browser.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
import { installPictureView } from "./helpers/pictureView.mjs";
import { installSeed } from "./helpers/seededPage.mjs";
import {
  GPU_ARGS,
  holdOffHappenings,
  SLACK,
  SLOW,
  SOFTWARE,
  hudLive,
  neutralQuery,
  realErrors,
  setClock,
  skipIntro,
  startNew,
  suppressDraws,
  until,
  waitTitle,
  watchErrors,
} from "./lib.mjs";
import { watchRun } from "./look-memory.mjs";
import { checkScenes, readCrop, readPictures } from "./look-pictures.mjs";
import { titlePictures } from "./look-title.mjs";
import { WEATHER } from "./look-weather.mjs";

function selfTimes(profile, frames, top) {
  const per = (profile.endTime - profile.startTime) / 1000 / profile.samples.length;
  const frameOf = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
  const self = new Map();
  let busy = 0;
  for (const id of profile.samples) {
    const f = frameOf.get(id);
    if (/^\((idle|program|root|garbage collector)\)$/.test(f.functionName)) continue;
    const key = `${f.functionName || "(anonymous)"} ${f.url.split("/").pop()}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + per);
    busy += per;
  }
  const r = (v) => +(v / frames).toFixed(3);
  return {
    cpuMsPerFrame: r(busy),
    top: [...self]
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([fn, ms]) => ({ fn, msPerFrame: r(ms) })),
  };
}

function allocators(head, seconds, frames, top) {
  const self = new Map();
  let total = 0;
  const name = (f) => `${f.functionName || "(anonymous)"} ${f.url.split("/").pop()}:${f.lineNumber + 1}`;
  const walk = (n, chain) => {
    const f = n.callFrame;
    if (n.selfSize > 0) {
      const caller = f.url && !/three/.test(f.url) ? null : chain.findLast((c) => c.url && !/three/.test(c.url));
      const key = f.url ? name(f) + (caller ? ` <- ${name(caller)}` : "") : `${name(f)} <- ${chain.length ? name(chain[chain.length - 1]) : "?"}`;
      self.set(key, (self.get(key) ?? 0) + n.selfSize);
      total += n.selfSize;
    }
    chain.push(f);
    for (const c of n.children) walk(c, chain);
    chain.pop();
  };
  walk(head, []);
  const mb = (v) => +(v / 1048576 / seconds).toFixed(2);
  return {
    allocMBPerSec: mb(total),
    allocKBPerFrame: +(total / 1024 / Math.max(1, frames)).toFixed(1),
    topAlloc: [...self]
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([fn, bytes]) => ({ fn, mbPerSec: mb(bytes) })),
  };
}

const args = process.argv.slice(2);
const pos = [];
const opt = {
  at: null,
  venue: null,
  flags: "",
  style: "",
  weather: null,
  time: null,
  yaw: null,
  dist: null,
  pitch: null,
  shot: null,
  perf: 0,
  profile: 0,
  heap: false,
  top: 20,
  ski: false,
  settle: null,
  seed: null,
  low: false,
  date: null,
  phone: false,
  roots: false,
  front: false,
  title: false,
  gfx: "",
  do: null,
  dpr: "",
  size: "",
  freeze: false,
  cam: null,
  hide: null,
  only: null,
  crop: null,
  "no-hud": false,
};
const WITH_VALUE = new Set([
  "at",
  "venue",
  "flags",
  "style",
  "weather",
  "time",
  "date",
  "yaw",
  "dist",
  "pitch",
  "shot",
  "perf",
  "profile",
  "top",
  "settle",
  "seed",
  "do",
  "gfx",
  "dpr",
  "size",
  "cam",
  "hide",
  "only",
  "crop",
]);
const stops = [];
const steps = [];
const STEPS = new Set(["do", "shot", "date", "time", "weather", "cam", "hide", "only", "crop"]);
for (let i = 0; i < args.length; i++) {
  const m = /^--([a-z-]+)(?:=(.*))?$/.exec(args[i]);
  if (!m) {
    pos.push(args[i]);
    continue;
  }
  const [, k, inline] = m;
  if (!(k in opt)) throw new Error(`unknown option --${k}`);
  if (!WITH_VALUE.has(k)) opt[k] = true;
  else if (k === "at" || k === "venue") stops.push(parseStop(inline ?? args[++i], k === "venue"));
  else if (STEPS.has(k)) steps.push([k, inline ?? args[++i]]);
  else opt[k] = inline ?? args[++i];
}
const [base, outDir] = pos;
if (!base || !outDir) {
  console.error(
    "usage: node tests/e2e/look.mjs <base url> <out dir> [--title] [--at <place|x,z>[@yaw=,dist=,pitch=]]... [--venue <id>[:<point>]]... [--yaw r] [--dist m] [--pitch r]",
  );
  console.error(
    `       [--date YYYY-MM-DD[THH:MM]] [--time HH:MM] [--weather ${Object.keys(WEATHER).join("|")}] [--low] [--phone] [--flags=a,b] [--style <id>] [--front] [--gfx low|medium|high]`,
    "       [--size WxH] [--dpr n] [--do js|wait:ms|frames:n]... [--freeze] [--cam x,y,z,lookX,lookY,lookZ] [--hide mesh]... [--only mesh]... [--crop x,y,w,h] [--no-hud] [--shot name]... [--perf seconds] [--profile seconds [--ski] [--heap] [--top n]] [--settle frames] [--seed n] [--roots]",
  );
  process.exit(2);
}
if (!stops.length) stops.push(parseStop("square"));
const pictures = readPictures(steps);
checkScenes(pictures, stops.length);
if (pictures.some((p) => p.weather && !Object.hasOwn(WEATHER, p.weather))) throw new Error(`--weather is one of ${Object.keys(WEATHER).join(", ")}`);
if (stops.some((s) => s.venue) && (opt.ski || opt.roots)) throw new Error("--ski and --roots measure outdoors: leave out --venue");
fs.mkdirSync(outDir, { recursive: true });

const PLACES = {
  square: (L) => {
    const [x, z] = L.world.stats?.square ?? L.world.square;
    return [x, z + 8];
  },
  hotel: (L) => L.world.features.spawns.find((s) => s.id === "village"),
  frontslope: (L) => L.world.features.spawns.find((s) => s.id === "frontslope"),
  summit: (L) => L.world.features.spawns.find((s) => s.id === "summit"),
  mainroad: (L) => {
    const r = L.world.features.roads.find((r) => r.id === "r23447651");
    return r.points[r.points.length >> 1];
  },
  liftbottom: (L) => L.world.features.lifts[0].points[0],
};

function parseStop(s, venue = false) {
  const [where, extra = ""] = s.split("@");
  const stop = { label: where.replace(/[^\w.-]+/g, "_"), where, venue };
  for (const kv of extra.split(",").filter(Boolean)) {
    const [k, v] = kv.split("=");
    stop[k] = Number(v);
  }
  return stop;
}
// two stops at the same place must not overwrite each other's picture
stops.forEach((s, i) => {
  if (stops.some((o, j) => j !== i && o.label === s.label)) s.label += `_${i + 1}`;
});
const SIZE = /^(\d+)x(\d+)$/.exec(opt.size || "");
if (opt.size && !SIZE) throw new Error("--size is WIDTHxHEIGHT, e.g. 640x360");
for (const p of pictures) if (p.cam) p.cam = p.cam.split(",").map(Number);
const view = SIZE ? { width: Number(SIZE[1]), height: Number(SIZE[2]) } : opt.phone ? { width: 844, height: 390 } : { width: 1280, height: 720 };
for (const p of pictures) if (p.crop) p.crop = readCrop(p.crop, view);
const cams = pictures.flatMap((p) => (p.cam ? [p.cam] : []));
if (cams.some((c) => c.length !== 6 || c.some(Number.isNaN))) throw new Error("--cam is x,y,z,lookX,lookY,lookZ");
if (opt.freeze && !SOFTWARE) throw new Error("--freeze needs software WebGL, or the game draws over it: put E2E_RENDER=software in front of the command");
if (opt.freeze && (opt.perf || opt.roots)) throw new Error("--freeze does not go with --perf or --roots: they let the game draw every frame, over the picture");
if (opt["no-hud"] && !pictures.some((p) => p.shot)) throw new Error("--no-hud changes a picture: give a --shot too");
if (cams.length && !opt.freeze) throw new Error("--cam needs --freeze: the game moves the camera again on the next frame");
const SEED = opt.seed === null ? null : Number(opt.seed);
if (SEED !== null && !(Number.isInteger(SEED) && SEED >= 0 && opt.seed !== "")) throw new Error("--seed is a whole number, e.g. --seed 1");
// a seeded frame is always 1/60 s, where a software frame is about 1/10 s, so the crowd needs more of them to fill in
const SETTLE = Number(opt.settle ?? (SEED === null ? 30 : 120));
const SEED_STEP_MS = 1000 / 60;
const SEED_START_MS = 600_000;
const SEED_DATE = "2026-01-15T12:00:00+02:00";
const num = (v) => (v === null || v === "" ? null : Number(v));

const frames = (page, n) =>
  page.evaluate(
    (n) =>
      window.__seed
        ? window.__seed.run(n)
        : new Promise((res) => {
            let i = 0;
            const f = () => (++i < n ? requestAnimationFrame(f) : res());
            requestAnimationFrame(f);
          }),
    n,
  );

const untilTrue = async (page, fn, arg, timeout) => {
  if (SEED === null) return until(page, fn, arg, timeout);
  await page.evaluate(`window.__seed.run(${Math.ceil(timeout / SEED_STEP_MS)}, () => (${fn})(${JSON.stringify(arg)}))`);
  return page.evaluate(fn, arg);
};

async function enterSeeded(page) {
  await page.evaluate(() => {
    const title = window.__levi.state;
    window.__seedTripBegun = () => window.__levi.state !== title;
  });
  await startNew(page);
  const space = (type) =>
    opt.phone
      ? page.evaluate((t) => window.dispatchEvent(new KeyboardEvent(t, { code: "Space" })), type)
      : page.keyboard[type === "keydown" ? "down" : "up"]("Space");
  // the film moves the clouds and the chairs: no frame runs before it has heard the key, or it plays for as long as that takes
  const heard = () => !!document.querySelector(".hold-skip.on") || window.__seedTripBegun();
  const giveUp = Date.now() + 45000 * SLACK;
  for (;;) {
    await space("keydown");
    if (await page.evaluate(heard)) break;
    await space("keyup");
    if (Date.now() > giveUp) return false;
    await page.waitForTimeout(50);
  }
  await page.evaluate((ms) => {
    window.__seed.setClock(ms);
    void window.__seed.run(Number.POSITIVE_INFINITY, window.__seedTripBegun);
  }, SEED_START_MS / 2);
  const begun = await until(page, () => window.__seedTripBegun(), null, 45000);
  await space("keyup");
  if (!begun) return false;
  await page.evaluate(() => window.__seed.pause());
  // two jobs the game starts 3 to 4 s after loading keep the browser's clock: a GPU gets here before them
  if (!SOFTWARE) await page.waitForTimeout(5000);
  await page.evaluate((ms) => window.__seed.restart(ms), SEED_START_MS);
  return untilTrue(page, hudLive, null, 10000);
}

// Runs the real render path with the GL draw calls turned into no-ops, so the CPU time is the game's JS plus three's
// traversal and state setup, not rasterisation (which software WebGL would drown it in).
async function profileFrames(page, ctx, stop, target) {
  const seconds = Number(opt.profile);
  const cdp = await ctx.newCDPSession(page);
  await page.evaluate(
    ({ ski }) => {
      const L = window.__levi;
      const gl = L.renderer.getContext();
      const kept = {};
      for (const k of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced", "drawRangeElements"]) {
        kept[k] = gl[k];
        gl[k] = () => {};
      }
      window.__profileRestore = () => {
        for (const k in kept) gl[k] = kept[k];
        if ("__e2eDraw" in window) window.__e2eDraw = 0;
      };
      if ("__e2eDraw" in window) window.__e2eDraw = Number.POSITIVE_INFINITY;
      if (ski) {
        L.state.stats.hasSkis = true;
        L.state.stats.xcSkis = false;
        if (L.state.player.mode !== "ski") L.commands.push({ type: "toggleSkis" });
      }
    },
    { ski: opt.ski },
  );
  const resume = () => page.evaluate(() => void window.__seed?.run(Number.POSITIVE_INFINITY));
  await resume();
  if (opt.ski && !(await until(page, () => window.__levi.state.player.mode === "ski", null, 10000))) throw new Error("the skis never went on");
  await frames(page, Number(opt.settle ?? 30));
  await resume();
  if (opt.ski) await page.keyboard.down("KeyW");
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
  await cdp.send("Profiler.start");
  if (opt.heap) {
    await cdp.send("HeapProfiler.startSampling", {
      samplingInterval: 2048,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
  }
  const t0 = Date.now();
  const from = { x: target.x, z: target.z };
  await page.evaluate(() => {
    window.__profileFrames = 0;
    window.__profileCounting = true;
    const f = () => {
      if (!window.__profileCounting) return;
      window.__profileFrames++;
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  const sample = () =>
    page.evaluate(
      ({ from, reset }) => {
        const L = window.__levi;
        const p = L.state.player;
        if (reset && Math.hypot(p.x - from.x, p.z - from.z) > 250) L.commands.push({ type: "teleport", x: from.x, z: from.z, yaw: p.yaw });
        const r = L.renderer.info.render;
        return { calls: r.calls, tris: r.triangles, frames: window.__profileFrames, speed: p.speed };
      },
      { from, reset: opt.ski },
    );
  const seen = [];
  while (Date.now() - t0 < seconds * 1000) {
    await page.waitForTimeout(500);
    seen.push(await sample());
  }
  const { profile } = await cdp.send("Profiler.stop");
  const heapProfile = opt.heap ? (await cdp.send("HeapProfiler.stopSampling")).profile : null;
  const last = seen[seen.length - 1];
  const framesDrawn = last.frames;
  const heap = opt.heap ? allocators(heapProfile.head, (Date.now() - t0) / 1000, Math.max(1, framesDrawn), Number(opt.top)) : {};
  if (opt.ski) await page.keyboard.up("KeyW");
  await page.evaluate(() => {
    window.__profileCounting = false;
    window.__profileRestore();
  });
  await cdp.detach();
  const q = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  return {
    seconds,
    frames: framesDrawn,
    calls: q(seen.map((x) => x.calls)),
    triangles: q(seen.map((x) => x.tris)),
    ...(opt.ski ? { medianSpeed: +q(seen.map((x) => x.speed)).toFixed(1) } : {}),
    ...selfTimes(profile, Math.max(1, framesDrawn), Number(opt.top)),
    ...heap,
  };
}

async function leaveVenue(page) {
  if (!(await page.evaluate(() => !!window.__levi.state.interior))) return true;
  await page.evaluate(() => window.__levi.commands.push({ type: "leave" }));
  return untilTrue(page, () => !window.__levi.state.interior, null, 10000);
}

// the game gives up on a door after 450 ms, which one slow software-WebGL frame can use up, so a shut door gets a second try
async function enterVenue(page, where) {
  const [id, point = ""] = where.split(":");
  let result;
  for (let i = 0; i < 2; i++) {
    result = await page.evaluate(([id, point]) => (window.__seed?.during ?? ((p) => p))(window.__levi.setup.interior(id, point)), [id, point]);
    if (result === true || !/door would not open/.test(result)) break;
  }
  return result;
}

// the picture would show the black fade of a door instead of the world
async function doorFadeOver(page) {
  if (!(await untilTrue(page, () => !window.__levi.interiors.busy, null, 10000))) throw new Error("a door's black fade never ended");
}

async function goOutdoors(page, stop, target) {
  const coords = /^(-?[\d.]+),(-?[\d.]+)$/.exec(stop.where);
  if (coords) [target.x, target.z] = [Number(coords[1]), Number(coords[2])];
  else {
    if (!PLACES[stop.where]) throw new Error(`unknown place "${stop.where}": ${Object.keys(PLACES).join(", ")} or x,z`);
    const p = await page.evaluate(`(${PLACES[stop.where]})(window.__levi)`);
    [target.x, target.z] = Array.isArray(p) ? p : [p.x, p.z];
  }
  await page.evaluate(({ x, z, yaw }) => window.__levi.commands.push({ type: "teleport", x, z, yaw }), {
    ...target,
    yaw: stop.yaw ?? num(opt.yaw) ?? 0,
  });
  const arrived = await untilTrue(page, ({ x, z }) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, target, 10000);
  if (!arrived) throw new Error(`the player never reached ${stop.where}`);
}

// without its own numbers a stop gets the game's own camera, never the one the stop before it asked for
function aimCamera(page, stop, home) {
  return page.evaluate(
    (cam) => {
      const { rig, state, commands } = window.__levi;
      const yaw = cam.yaw ?? rig.yaw;
      const room = state.interior;
      if (room && cam.yaw !== null) commands.push({ type: "interiorWarp", x: room.x, z: room.z, yaw });
      rig.yaw = cam.front ? yaw + Math.PI : yaw; // the camera sits behind the rig's yaw, so +PI looks at the avatar's face
      if (cam.pitch !== null) rig.pitch = cam.pitch;
      rig.dist = cam.dist;
      rig.autoFollow = false;
      rig.snap();
    },
    {
      yaw: stop.yaw ?? num(opt.yaw) ?? (stop.venue ? null : 0),
      front: stop.front === 1 || (opt.front && stop.front !== 0),
      dist: stop.dist ?? num(opt.dist) ?? home.dist,
      pitch: stop.pitch ?? num(opt.pitch) ?? (stop.venue ? null : home.pitch),
    },
  );
}

const ROADS_SETTLE_MS = 10_000;
const scene = { date: pictures[0].date, roadsAt: undefined, time: null, weather: null };
async function setScene(page, { date, time, weather }) {
  if (date && date !== scene.date) {
    if (!(await page.evaluate((d) => window.__leviSeason.setDate(d), date))) throw new Error(`--date ${date} is not YYYY-MM-DD[THH:MM] or MM-DD`);
    scene.date = date;
  }
  if (time && time !== scene.time) {
    await setClock(page, time);
    scene.time = time;
    // the storm was started at the old time of day, and may be over at this one
    if (WEATHER[scene.weather]?.blizzard) scene.weather = null;
  }
  if (weather && weather !== scene.weather) {
    // the storm starts from the game's own minute, which the weather reads once a frame
    if (WEATHER[weather].blizzard) await frames(page, 2);
    await page.evaluate(({ at, snow, cloud, blizzard, windX, windZ }) => {
      const w = window.__leviWeather;
      // the game adds offsetMs to the clock, so this holds its schedule at one moment; daylight and wind follow from it
      Object.defineProperty(w, "offsetMs", { configurable: true, get: () => at - Date.now() });
      w.force = { snow, cloud, windX, windZ };
      const wx = window.__leviWx;
      // begun an hour ago, so it is at full strength
      if (blizzard) wx.force("blizzard", -60);
      else if (wx.forced) {
        wx.force(null);
        wx.calm = true;
      }
    }, WEATHER[weather]);
    scene.weather = weather;
  }
  const roads = [scene.date, scene.time, scene.weather].join();
  if (roads !== scene.roadsAt) {
    // the roads thaw or freeze towards the season and weather over about ten seconds, after the start too
    if (SEED === null) await page.waitForTimeout(ROADS_SETTLE_MS);
    else await frames(page, Math.ceil(ROADS_SETTLE_MS / SEED_STEP_MS));
    scene.roadsAt = roads;
    // the shared clock only goes forward: turning it back five minutes would take a day and end a storm
    if (time && !(await page.evaluate(() => window.__levi.state.clockShared))) await setClock(page, time);
  }
}

const WAIT = /^(wait|frames):(\d+)$/;

async function runSteps(page, codes) {
  const results = [];
  for (const code of codes) {
    const wait = WAIT.exec(code);
    if (wait) {
      const n = Number(wait[2]);
      if (wait[1] === "frames") await frames(page, n);
      else if (SEED === null) await page.waitForTimeout(n);
      else await frames(page, Math.round(n / SEED_STEP_MS));
      continue;
    }
    const r = await page.evaluate(async (c) => {
      const result = new Function("L", `return (${c});`)(window.__levi);
      return await (window.__seed ? window.__seed.during(result) : result);
    }, code);
    if (r !== undefined && r !== null) results.push(r);
  }
  return results;
}

async function takePicture(page, picture, stop) {
  const { hide, only, crop } = picture;
  const bare = opt["no-hud"] || !!crop;
  await page.evaluate(`(${installPictureView})(window, ${JSON.stringify({ hide, only, offset: crop?.offset, bare })})`);
  try {
    // where the game draws every frame itself, the next ones have to be drawn this way first
    if (!SOFTWARE && SEED === null) await frames(page, 3);
    return await drawPicture(page, picture, stop);
  } finally {
    await page.evaluate(() => window.__pictureView.remove());
  }
}

// the middle of the picture, clear of the HUD at its edges; answers the colour when every pixel there is nearly it
function singleColour(page, png) {
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const [w, h] = [image.width >> 1, image.height >> 1];
    const g = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
    g.drawImage(image, image.width >> 2, image.height >> 2, w, h, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    for (let i = 4; i < px.length; i += 4) for (let c = 0; c < 3; c++) if (Math.abs(px[i + c] - px[c]) > 2) return null;
    return [px[0], px[1], px[2]].join(",");
  }, png.toString("base64"));
}

async function drawPicture(page, { shot, crop, cam = null, last = null }, stop) {
  let result = null;
  if (opt.freeze) {
    // the last step and the render share one page call: a frame between them would lose a short effect
    result = await page.evaluate(
      async ({ cam, last }) => {
        const L = window.__levi;
        const step = last === null ? null : new Function("L", `return (${last});`)(L);
        const r = await (window.__seed ? window.__seed.during(step) : step);
        if (cam) {
          L.camera.position.set(cam[0], cam[1], cam[2]);
          L.camera.lookAt(cam[3], cam[4], cam[5]);
          L.camera.updateMatrixWorld();
        }
        const indoors = !!L.state.interior;
        // the sky and the unseen ground follow the camera the game last drew with, not this one
        if (cam && !indoors) {
          L.world.update(0, L.camera);
          L.world.cullTerrain(L.camera);
        }
        window.__e2eDraw = (window.__e2eDraw ?? 0) + 1;
        // the game culls by distance around each frame it draws on phones and low graphics
        if (!indoors) {
          window.__cull?.capFog(L.scene);
          window.__cull?.distanceCull(L.scene, L.camera);
        }
        window.__gfx.render(indoors ? L.interiors.scene : L.scene, L.camera, !indoors);
        window.__cull?.restoreCull();
        return r;
      },
      { cam, last },
    );
  } else if (SEED !== null) {
    await page.evaluate(() => {
      if ("__e2eDraw" in window) window.__e2eDraw = 2;
      return window.__seed.run(2);
    });
  } else {
    await page.evaluate(
      () =>
        new Promise((res) => {
          if (!("__e2eDraw" in window)) return res();
          window.__e2eDraw = 2;
          const t0 = performance.now();
          const f = () => (window.__e2eDraw === 0 || performance.now() - t0 > 120000 ? res() : setTimeout(f, 50));
          f();
        }),
    );
  }
  if (SEED !== null) await page.evaluate(() => window.__seed.settleHud());
  const file = path.join(outDir, `${shot}${stops.length > 1 ? `-${stop.label}` : ""}.png`);
  const view = await page.evaluate(() => window.__pictureView?.report());
  if (view?.missing.length) throw new Error(`no mesh called ${view.missing.join(", ")} at ${stop.where}; names there: ${view.names.join(", ")}`);
  const png = await page.screenshot({ path: file, timeout: 30000 * SLACK, ...(crop ? { clip: crop.clip } : {}) });
  // a crop may rightly be one flat wall
  const flat = crop ? null : await singleColour(page, png);
  const blank = flat && (await page.evaluate(() => window.__levi.camera.position.toArray().map((v) => +v.toFixed(1))));
  const drawn = await page.evaluate(() => (({ calls, triangles }) => ({ calls, triangles }))(window.__levi.renderer.info.render));
  if (flat) failed = true;
  const error = flat ? { error: `the picture is a single colour (rgb ${flat}), camera at ${blank}` } : {};
  return { line: { shot: file, ...(view?.hidden ? { hidden: view.hidden } : {}), ...drawn, ...error }, result };
}

const watch = watchRun((error) => {
  console.log(JSON.stringify({ error }));
  // Playwright kills its browser when this process ends; a browser out of memory may never answer close()
  process.exit(1);
});
const browser = await chromium.launch({ args: GPU_ARGS });
let failed = false;
let page;
try {
  const query = `&noairport&shadercheck${opt.low ? "&lowgfx=1" : ""}${opt.flags ? `&flags=${opt.flags}` : ""}${opt.style ? `&style=${encodeURIComponent(opt.style)}` : ""}${scene.date ? `&date=${encodeURIComponent(scene.date)}` : ""}`;
  const url = `${base.replace(/\/$/, "")}/?debug${query}${neutralQuery(query)}`;
  if (opt.title) {
    const errors = await titlePictures(browser, url, outDir);
    if (errors.length) console.log(JSON.stringify({ errors }));
    await browser.close();
    process.exit(errors.length ? 1 : 0);
  }
  const ctx = await browser.newContext(
    opt.phone
      ? { viewport: view, deviceScaleFactor: Number(opt.dpr || 2), isMobile: true, hasTouch: true }
      : { viewport: view, deviceScaleFactor: Number(opt.dpr || 1) },
  );
  page = watchErrors(await ctx.newPage());
  // software WebGL keeps the page busy for tens of seconds at a time; Playwright's 30 s click limit then fails at Create
  page.setDefaultTimeout(120000 * SLOW);
  if (SOFTWARE && process.env.E2E_POINTER_LOCK !== "real") await page.addInitScript(fakePointerLock);
  // the quality setting, since automatic picks the low tier on software WebGL
  if (opt.gfx) await page.addInitScript((g) => localStorage.setItem("levisim.gfx", g), opt.gfx);
  if (SEED !== null || (!opt.perf && !opt.roots)) await suppressDraws(page);
  if (SEED !== null) {
    await page.addInitScript(`(${installSeed})(window, ${JSON.stringify({ seed: SEED, stepMs: SEED_STEP_MS, date: SEED_DATE })})`);
    // a room's players and clock and the server's answers differ every run, so a seeded run always plays offline
    await page.routeWebSocket(/.*/, (ws) => ws.close());
    await page.route("**/api/**", (route) => route.fulfill({ status: 502 }));
  }
  // the real sky over Levi would pull the held weather's daylight and wind away
  if (pictures.some((p) => p.weather)) await page.route("**/api/weather", (route) => route.fulfill({ status: 204 }));
  await page.goto(url);
  watch.at("loading the game");
  await waitTitle(page);
  watch.at("starting the trip");
  if (SEED === null) await startNew(page);
  if (!(SEED === null ? await skipIntro(page, { synthetic: opt.phone }) : await enterSeeded(page))) throw new Error("the HUD never came up");

  if (pictures.some((p) => p.weather)) await holdOffHappenings(page, ["aurora", "storm"]);
  await setScene(page, pictures[0]);
  const home = await page.evaluate(() => ({ dist: window.__levi.rig.dist, pitch: window.__levi.rig.pitch }));
  for (const stop of stops) {
    const target = { x: 0, z: 0 };
    watch.at(`going to ${stop.where}`);
    if (!(await leaveVenue(page))) throw new Error(`could not leave the venue before ${stop.where}`);
    if (stop.venue) {
      const entered = await enterVenue(page, stop.where);
      if (entered !== true) {
        failed = true;
        console.log(JSON.stringify({ stop: stop.label, error: entered }));
        continue;
      }
      Object.assign(target, await page.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z })));
    } else await goOutdoors(page, stop, target);
    await doorFadeOver(page);
    await aimCamera(page, stop, home);
    let line;
    for (const picture of pictures) {
      if (line) console.log(JSON.stringify(line));
      watch.at(`${picture.shot ? `preparing picture ${picture.shot}` : "settling"} at ${stop.where}`);
      await setScene(page, picture);
      const codes = [...picture.do];
      const instant = opt.freeze && picture.shot && SETTLE === 0 && codes.length > 0 && !WAIT.test(codes.at(-1));
      const last = instant ? codes.pop() : null;
      const done = await runSteps(page, codes);
      await frames(page, instant ? 2 : SETTLE);
      if (SEED !== null) {
        // the terrain shade worker answers in real time: let its last answer land on the picture
        await page.waitForTimeout(1500);
        await frames(page, 2);
      }
      const seen = await page.evaluate(() => {
        const { camera, state, rig } = window.__levi;
        const p = state.player;
        if (state.interior) return {};
        return { cam: +Math.hypot(camera.position.x - p.x, camera.position.z - p.z).toFixed(1), rig: +rig.dist.toFixed(1) };
      });
      if (picture.shot) watch.at(`drawing picture ${picture.shot} at ${stop.where}`);
      const taken = picture.shot ? await takePicture(page, { ...picture, last }, stop) : null;
      if (taken && taken.result !== undefined && taken.result !== null) done.push(taken.result);
      line = {
        ...seen,
        ...(done.length ? { do: done } : {}),
        stop: stop.label,
        x: +target.x.toFixed(1),
        z: +target.z.toFixed(1),
        low: opt.low,
        phone: opt.phone,
        ...(SEED === null ? {} : { clock: Math.round(await page.evaluate(() => performance.now())) }),
        ...taken?.line,
      };
    }
    if (Number(opt.perf) > 0 || opt.roots || Number(opt.profile) > 0) watch.at(`measuring ${stop.where}`);
    if (Number(opt.perf) > 0) {
      // the frames before were not drawn: keep shader compiles and uploads out of the measured ones
      if (SEED !== null && SOFTWARE)
        await page.evaluate(() => {
          window.__e2eDraw = 2;
          return window.__seed.run(2);
        });
      Object.assign(
        line,
        await page.evaluate(
          ({ ms, seededFrames }) =>
            new Promise((res) => {
              const R = window.__levi.renderer;
              const dt = [],
                calls = [],
                tris = [];
              const realNow = window.__seed?.realNow ?? (() => performance.now());
              let last = realNow();
              const t0 = last;
              if (window.__seed && "__e2eDraw" in window) window.__e2eDraw = Number.POSITIVE_INFINITY;
              void window.__seed?.run(Number.POSITIVE_INFINITY);
              const f = () => {
                const now = realNow();
                dt.push(now - last);
                last = now;
                calls.push(R.info.render.calls);
                tris.push(R.info.render.triangles);
                if (window.__seed ? dt.length < seededFrames : now - t0 < ms) return requestAnimationFrame(f);
                const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
                const r = (v) => +v.toFixed(2);
                window.__seed?.pause();
                if (window.__seed && "__e2eDraw" in window) window.__e2eDraw = 0;
                res({
                  frames: dt.length,
                  medianMs: r(q(dt, 0.5)),
                  p90Ms: r(q(dt, 0.9)),
                  worstMs: r(Math.max(...dt)),
                  calls: q(calls, 0.5),
                  triangles: q(tris, 0.5),
                  textures: R.info.memory.textures,
                  geometries: R.info.memory.geometries,
                });
              };
              requestAnimationFrame(f);
            }),
          // every seeded run measures the same frames; a software frame takes over a second, so there only a few
          { ms: Number(opt.perf) * 1000, seededFrames: SOFTWARE ? 12 : Math.ceil(Number(opt.perf) * 60) },
        ),
      );
    }
    if (opt.roots) {
      line.roots = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const { renderer, scene } = window.__levi;
            const roots = [];
            for (const root of scene.children.filter((root) => root.visible)) {
              roots.push({ objects: [root], name: root.name || `${root.type}#${roots.length}` });
              if (root.name === "world") {
                for (const child of root.children.filter((child) => child.visible))
                  roots.push({ objects: [child], name: `world/${child.name || child.type + "#" + roots.length}` });
                const props = root.children.find((child) => child.name === "props");
                if (props) {
                  const names = [...new Set(props.children.map((child) => child.name || child.type))];
                  for (const name of names)
                    roots.push({
                      objects: props.children.filter((child) => (child.name || child.type) === name),
                      name: `world/props/${name}`,
                    });
                }
              }
            }
            const result = [];
            let parents = [];
            const count = () => {
              const r = renderer.info.render;
              return { calls: r.calls, triangles: r.triangles };
            };
            const afterFrames = (n, fn) => {
              const frame = () => (--n > 0 ? requestAnimationFrame(frame) : fn());
              requestAnimationFrame(frame);
            };
            let all = null;
            if (window.__seed && "__e2eDraw" in window) window.__e2eDraw = Number.POSITIVE_INFINITY;
            void window.__seed?.run(Number.POSITIVE_INFINITY);
            const next = () => {
              const entry = roots.shift();
              if (!entry) {
                window.__seed?.pause();
                if (window.__seed && "__e2eDraw" in window) window.__e2eDraw = 0;
                resolve(result);
                return;
              }
              const { objects, name } = entry;
              parents = objects.map((object) => object.parent);
              for (const object of objects) object.removeFromParent();
              afterFrames(2, () => {
                let meshes = 0;
                for (const object of objects)
                  object.traverse((o) => {
                    if (o.isMesh) meshes++;
                  });
                const hidden = count();
                result.push({
                  name,
                  meshes,
                  calls: Math.max(0, all.calls - hidden.calls),
                  triangles: Math.max(0, all.triangles - hidden.triangles),
                });
                for (let i = 0; i < objects.length; i++) parents[i]?.add(objects[i]);
                afterFrames(2, next);
              });
            };
            afterFrames(2, () => {
              all = count();
              result.push({ name: "all", meshes: 0, ...all });
              next();
            });
          }),
      );
    }
    if (Number(opt.profile) > 0) {
      line.profile = await profileFrames(page, ctx, stop, target);
      await page.evaluate(() => window.__seed?.pause());
    }
    console.log(JSON.stringify(line));
  }
  if (!pictures.some((p) => p.shot || p.do.length) && !Number(opt.perf) && !Number(opt.profile) && !opt.roots)
    console.error("no picture was saved: add --shot NAME");
} catch (e) {
  failed = true;
  console.log(JSON.stringify({ error: String(e.message ?? e) }));
} finally {
  // an offline preview has no Worker, so its API calls fail with 502
  const errs = page ? realErrors(page, /Failed to load resource: the server responded with a status of 502/) : [];
  if (errs.length) {
    failed = true;
    const isShader = (e) => /THREE\.WebGLProgram/.test(e);
    console.log(JSON.stringify({ errors: [...errs.filter(isShader), ...errs.filter((e) => !isShader(e))].slice(0, 5) }));
  }
  await browser.close();
  watch.stop();
}
process.exit(failed ? 1 : 0);
