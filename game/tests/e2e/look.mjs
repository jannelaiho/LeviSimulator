// Look script: screenshots and frame measurements at one or more places, in one browser.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { crowdScript } from "./helpers/crowd.mjs";
import { frameLimit, liftGameLimits, NO_DISPLAY_LIMIT } from "./helpers/frameLimits.mjs";
import { filmCamera } from "./helpers/cameraFilm.mjs";
import { countDraws, featureCosts, sampleTimes, watchHooks } from "./helpers/featureCosts.mjs";
import { combineRounds, leaveOutDraws, measureInTurns, playedFrames } from "./helpers/inTurns.mjs";
import { findLoneTree, holdCamera, readTree, TREE_KINDS } from "./helpers/loneTree.mjs";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
import { traceFrame, traceText } from "./helpers/moveTrace.mjs";
import { installPictureView } from "./helpers/pictureView.mjs";
import { markProfileClock, onProfileClock, placeOf, slowFrames, withoutMark } from "./helpers/slowFrames.mjs";
import { isPerDraw, steadyTime } from "./helpers/steadyTime.mjs";
import { crowdStillMoving, joinCrowd } from "./helpers/seededCrowd.mjs";
import { enterSeeded, readSeed, SEED_STEP_MS, seedPage, settleShade, untilSeeded } from "./helpers/seededTrip.mjs";
import { doorFadeOver, enterVenue, leaveVenue } from "./helpers/venueStop.mjs";
import {
  debugQuery,
  GPU_ARGS,
  holdOffHappenings,
  SLACK,
  SLOW,
  SOFTWARE,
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
import { checkScenes, farCamWarning, readCrop, readFilm, readPictures, savesNothing } from "./look-pictures.mjs";
import { checkStyle } from "./look-styles.mjs";
import { titlePictures } from "./look-title.mjs";
import { WEATHER } from "./look-weather.mjs";

function selfTimes(profile, frames, top, calls) {
  const spent = sampleTimes(profile);
  const frameOf = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
  const callerOf = new Map(profile.nodes.flatMap((n) => (n.children ?? []).map((c) => [c, n.callFrame.functionName])));
  const self = new Map();
  let busy = 0;
  let perDraw = 0;
  for (const [i, id] of profile.samples.entries()) {
    const per = spent[i];
    const f = frameOf.get(id);
    if (/^\((idle|program|root|garbage collector)\)$/.test(f.functionName)) continue;
    const key = placeOf(f);
    self.set(key, (self.get(key) ?? 0) + per);
    busy += per;
    if (isPerDraw(f.functionName, callerOf.get(id))) perDraw += per;
  }
  const r = (v) => +(v / frames).toFixed(3);
  return {
    cpuMsPerFrame: r(busy),
    ...steadyTime({ busyMs: busy / frames, perDrawMs: perDraw / frames, calls }),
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

const WAIT = /^(wait|frames):(\d+)$/;
const PRINT = /^print:/;
const num = (v) => (v === null || v === "" ? null : Number(v));

const args = process.argv.slice(2);
const pos = [];
const opt = {
  at: null,
  venue: null,
  tree: null,
  flags: "",
  query: "",
  style: null,
  weather: null,
  time: null,
  yaw: null,
  dist: null,
  pitch: null,
  shot: null,
  perf: 0,
  uncapped: false,
  profile: 0,
  heap: false,
  slowest: 0,
  raw: null,
  trace: null,
  draws: false,
  live: false,
  top: 20,
  ski: false,
  settle: null,
  seed: null,
  crowd: null,
  against: null,
  switch: null,
  turns: 90,
  low: false,
  date: null,
  phone: false,
  roots: false,
  front: false,
  title: false,
  gfx: "",
  do: null,
  print: null,
  dpr: "",
  size: "",
  freeze: false,
  cam: null,
  hide: null,
  only: null,
  crop: null,
  film: null,
  "no-hud": false,
};
const WITH_VALUE = new Set([
  "at",
  "venue",
  "tree",
  "flags",
  "query",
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
  "slowest",
  "raw",
  "trace",
  "top",
  "settle",
  "seed",
  "crowd",
  "against",
  "switch",
  "turns",
  "do",
  "print",
  "gfx",
  "dpr",
  "size",
  "cam",
  "hide",
  "only",
  "crop",
  "film",
]);
const stops = [];
const during = [];
let place = null;
const steps = [];
const STEPS = new Set(["do", "print", "shot", "date", "time", "weather", "cam", "hide", "only", "crop", "film"]);
for (let i = 0; i < args.length; i++) {
  const m = /^--([a-z-]+)(?:=(.*))?$/.exec(args[i]);
  if (!m) {
    pos.push(args[i]);
    continue;
  }
  const [, k, inline] = m;
  if (!(k in opt) && k !== "during") throw new Error(`unknown option --${k}`);
  if (!WITH_VALUE.has(k) && k !== "during") opt[k] = true;
  else if (k === "at" || k === "venue") {
    place = parseStop(inline ?? args[++i], k === "venue");
    stops.push(place);
  } else if (k === "tree") {
    place ??= parseStop("square");
    if (place.venue) throw new Error("--tree looks for a tree near the --at before it, not near a --venue");
    const tree = readTree(inline ?? args[++i], place);
    // the first tree near a place takes the stop of the place itself
    if (stops.at(-1) === place) stops.pop();
    stops.push(tree);
  } else if (k === "during") during.push(inline ?? args[++i]);
  else if (STEPS.has(k)) steps.push([k, inline ?? args[++i]]);
  else opt[k] = inline ?? args[++i];
}
const [base, outDir] = pos;
if (!base || !outDir) {
  console.error(
    "usage: node tests/e2e/look.mjs <base url> <out dir> [--title] [--at <place|x,z>[@yaw=,dist=,pitch=]]... [--venue <id>[:<point>]]... [--tree spruce|snow|pine|birch[@dist=m]]... [--yaw r] [--dist m] [--pitch r]",
  );
  console.error(
    `       [--date YYYY-MM-DD[THH:MM]] [--time HH:MM] [--weather ${Object.keys(WEATHER).join("|")}] [--low] [--phone] [--flags=a,b] [--query "a=1&b=2"] [--style <id>] [--front] [--gfx low|medium|high]`,
    "       [--size WxH] [--dpr n] [--do js|wait:ms|frames:n]... [--print js]... [--freeze] [--cam x,y,z,lookX,lookY,lookZ] [--hide mesh]... [--only mesh]... [--crop x,y,w,h] [--film every[xpictures]] [--no-hud] [--shot name]... [--perf seconds [--uncapped]] [--profile seconds [--ski] [--heap]] [--draws] [--top n] [--live] [--settle frames] [--seed n] [--roots]",
  );
  console.error("       --profile seconds [--during js|wait:ms|frames:n]... [--slowest n] [--raw file] [--trace file (with --seed)]");
  console.error("       --seed n [--crowd people] [--against <base url of the build before> | --switch <name on window>] [--turns pairs]");
  console.error("       --seed plays offline: no other players, and every answer of the server is a 502");
  process.exit(2);
}
if (!stops.length) stops.push(parseStop("square"));
const pictures = readPictures(steps);
checkScenes(pictures, stops.length);
const asked = new URLSearchParams(debugQuery(opt.query)).get("style");
for (const style of [opt.style, asked]) if (style !== null) checkStyle(style);
if (pictures.some((p) => p.weather && !Object.hasOwn(WEATHER, p.weather))) throw new Error(`--weather is one of ${Object.keys(WEATHER).join(", ")}`);
if (opt.uncapped && !(Number(opt.perf) > 0)) throw new Error("--uncapped is for --perf: give its seconds too");
if (stops.some((s) => s.tree) && (opt.ski || opt.front || ["yaw", "dist", "pitch"].some((k) => opt[k] !== null)))
  throw new Error("--tree places the camera itself, @dist= away: leave out --yaw, --dist, --pitch, --front and --ski");
if (stops.some((s) => s.tree) && opt.draws) throw new Error("--draws turns the camera around, and --tree holds it: use --at");
if (stops.some((s) => s.tree) && SOFTWARE && !opt.gfx && !opt.low && !opt.phone)
  console.error("look: without a graphics card the game picks low graphics, which draws other trees: give --gfx high for a computer's");
if (stops.some((s) => s.venue) && (opt.ski || opt.roots)) throw new Error("--ski and --roots measure outdoors: leave out --venue");
const SLOWEST = Number(opt.slowest);
if (!(Number.isInteger(SLOWEST) && SLOWEST >= 0)) throw new Error("--slowest is how many frames to name, e.g. --slowest 10");
if ((SLOWEST || opt.raw !== null || opt.trace !== null || during.length) && !(Number(opt.profile) > 0))
  throw new Error("--slowest, --raw, --trace and --during belong to --profile: give its seconds too");
if (during.some((code) => PRINT.test(code))) throw new Error("--during takes no print: step, as nothing is drawn during a profile");
if (opt.trace !== null && opt.seed === null) throw new Error("--trace needs --seed: without it everybody moves differently in every run");
const CROWD = num(opt.crowd);
const COMPARES = opt.against !== null || opt.switch !== null;
const TURNS = Number(opt.turns);
if (CROWD !== null && opt.seed === null) throw new Error("--crowd needs --seed: without it the people walk differently in every run");
if (CROWD !== null && stops.some((s) => s.venue)) throw new Error("--crowd walks, skis and drives outdoors: leave out --venue");
if (opt.against !== null && opt.switch !== null) throw new Error("--against compares two builds and --switch two ways inside one: give one of them");
if (COMPARES && opt.seed === null) throw new Error("--against and --switch need --seed, so that both sides play the same frames");
if (
  COMPARES &&
  (pictures.some((p) => p.shot) ||
    opt.title ||
    opt.perf ||
    opt.profile ||
    opt.roots ||
    opt.draws ||
    opt.freeze ||
    opt.ski ||
    steps.some(([k]) => k === "print"))
)
  throw new Error("--against and --switch only measure: leave out --shot, --title, --freeze, --perf, --profile, --ski, --roots, --draws and --print");
if (COMPARES && !(Number.isInteger(TURNS) && TURNS >= 2)) throw new Error("--turns is how often each side has its turn in a round, 2 or more");
if (savesNothing(pictures, opt)) throw new Error("no picture was saved: add --shot NAME");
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
  // the reindeer statue stands in the planter that the seats tori:0:* go round
  statue: () => {
    const rim = window.__seats.list.filter((seat) => seat.key.startsWith("tori:0:"));
    const middle = (axis) => rim.reduce((sum, seat) => sum + seat[axis], 0) / rim.length;
    return [middle("x"), middle("z") + 6];
  },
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
const SEED = readSeed(opt.seed);
for (const p of pictures) if (p.film) p.film = readFilm(p.film);
const filmed = pictures.some((p) => p.film);
if (filmed && SEED === null) throw new Error("--film steps the game's clock frame by frame: give --seed 1 too");
if (filmed && (opt.freeze || stops.some((s) => s.tree))) throw new Error("--film shows the game's own camera: leave out --freeze, --cam and --tree");
if (pictures.some((p) => p.film && p.crop)) throw new Error("--film shows the whole screen: leave out --crop");
// a seeded frame is always 1/60 s, where a software frame is about 1/10 s, so the crowd needs more of them to fill in
const SETTLE = Number(opt.settle ?? (SEED === null ? 30 : 120));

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

const SEEDED_PROFILE_FPS = 30;
const untilTrue = SEED === null ? until : untilSeeded;

// whole rounds of the shadows, which are drawn every second or third frame
const DRAW_FRAMES = 12;

async function drawsPerGroup(page) {
  await leaveOutDraws(page);
  const draws = await page.evaluate(`(${countDraws})(window.__levi, window.__gfx, {
    directions: 4,
    frames: ${DRAW_FRAMES},
    run: ${SEED === null ? "(n) => new Promise((res) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : res()); requestAnimationFrame(f); })" : "(n) => window.__seed.run(n)"},
  })`);
  await page.evaluate(() => window.__drawAgain());
  return { ...draws, groups: draws.groups.slice(0, Number(opt.top)) };
}

function writeForStop(file, stop, text) {
  const { dir, name, ext } = path.parse(file);
  const to = path.resolve(dir, `${name}${stops.length > 1 ? `-${stop.label}` : ""}${ext}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, text);
  return to;
}

async function profileFrames(page, ctx, target, stop) {
  const seconds = Number(opt.profile);
  const cdp = await ctx.newCDPSession(page);
  await leaveOutDraws(page);
  if (opt.ski)
    await page.evaluate(() => {
      const L = window.__levi;
      L.state.stats.hasSkis = true;
      L.state.stats.xcSkis = false;
      if (L.state.player.mode !== "ski") L.commands.push({ type: "toggleSkis" });
    });
  if (!(await page.evaluate(() => window.__nameHooks(window.__levi.renderer))))
    throw new Error("no feature hooks were found: helpers/featureCosts.mjs no longer fits features/host.ts");
  if (opt.ski && !(await untilTrue(page, () => window.__levi.state.player.mode === "ski", null, 10000))) throw new Error("the skis never went on");
  await frames(page, Number(opt.settle ?? 30));
  const from = await page.evaluate(({ x, z }) => ({ x, z, yaw: window.__levi.state.player.yaw }), target);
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
  const mark = await page.evaluate(markProfileClock);
  if (opt.trace !== null) await page.evaluate(`window.__traceFrame = ${traceFrame}`);
  const t0 = Date.now();
  await page.evaluate(
    ({ from, reset }) => {
      const now = window.__seed?.realNow ?? (() => performance.now());
      window.__frameStarts = [];
      window.__frameDrew = [];
      let rendered = window.__levi.renderer.info.render.frame;
      window.__trace = [];
      window.__profileFrames = 0;
      window.__profileCalls = 0;
      window.__profileCounting = true;
      const L = window.__levi;
      const f = () => {
        if (!window.__profileCounting) return;
        window.__frameStarts.push(now());
        window.__frameDrew.push(rendered !== L.renderer.info.render.frame);
        rendered = L.renderer.info.render.frame;
        window.__profileFrames++;
        if (window.__traceFrame) window.__trace.push(window.__traceFrame(L));
        window.__profileCalls += L.renderer.info.render.calls;
        const p = L.state.player;
        // asked in the frame loop, with the first heading: a long seeded run then goes back at the same frame every time
        if (reset && Math.hypot(p.x - from.x, p.z - from.z) > 250) L.commands.push({ type: "teleport", ...from });
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    },
    { from, reset: opt.ski },
  );
  const sample = () =>
    page.evaluate(() => {
      const L = window.__levi;
      const r = L.renderer.info.render;
      return { calls: r.calls, tris: r.triangles, frames: window.__profileFrames, drawn: window.__profileCalls, speed: L.state.player.speed };
    });
  const seen = [];
  let over = false;
  const play = async () => {
    const done = await runSteps(page, during, stop);
    // a seeded profile covers the same frames in every run, however fast the build
    if (SEED === null) await page.waitForTimeout(seconds * 1000);
    else await page.evaluate((n) => window.__seed.run(n), Math.ceil(seconds * SEEDED_PROFILE_FPS));
    return done;
  };
  const playing = play().finally(() => (over = true));
  // awaited below, after the samples
  playing.catch(() => {});
  while (!over) {
    await page.waitForTimeout(500);
    seen.push(await sample());
  }
  const done = await playing;
  const { profile: marked } = await cdp.send("Profiler.stop");
  const heapProfile = opt.heap ? (await cdp.send("HeapProfiler.stopSampling")).profile : null;
  const { starts, drew, trace } = await page.evaluate(() => {
    window.__profileCounting = false;
    window.__drawAgain();
    return { starts: window.__frameStarts, drew: window.__frameDrew, trace: window.__trace };
  });
  const frameStarts = onProfileClock(marked, mark, starts);
  const profile = withoutMark(marked);
  const framesDrawn = frameStarts.length;
  const last = seen[seen.length - 1];
  const callsPerFrame = last.drawn / Math.max(1, last.frames);
  const heap = opt.heap ? allocators(heapProfile.head, (Date.now() - t0) / 1000, Math.max(1, framesDrawn), Number(opt.top)) : {};
  const costs = featureCosts({ profile, heap: heapProfile?.head, frames: Math.max(1, framesDrawn), top: Number(opt.top) });
  if (opt.ski) await page.keyboard.up("KeyW");
  await cdp.detach();
  const raw = { profile, heap: heapProfile?.head ?? null, frames: framesDrawn, calls: callsPerFrame, frameStarts };
  const q = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  return {
    seconds,
    frames: framesDrawn,
    calls: q(seen.map((x) => x.calls)),
    triangles: q(seen.map((x) => x.tris)),
    ...(opt.ski ? { medianSpeed: +q(seen.map((x) => x.speed)).toFixed(1) } : {}),
    ...selfTimes(profile, Math.max(1, framesDrawn), Number(opt.top), callsPerFrame),
    ...heap,
    ...(done.length ? { during: done } : {}),
    ...(SLOWEST ? { slow: slowFrames({ profile, starts: frameStarts, drew, top: SLOWEST }) } : {}),
    ...(opt.raw === null ? {} : { raw: writeForStop(opt.raw, stop, JSON.stringify(raw)) }),
    ...(opt.trace === null ? {} : { trace: writeForStop(opt.trace, stop, traceText(trace)) }),
    costs,
  };
}

const PUSHED_OUT_M = 40;

async function goToTree(page, stop, target) {
  const { kind, dist } = stop.tree;
  await findPlace(page, stop, target);
  const at = { type: TREE_KINDS.indexOf(kind), x: target.x, z: target.z, dist };
  const view = await page.evaluate(`(${findLoneTree})(window.__levi, ${JSON.stringify(at)})`);
  if (!view) throw new Error(`no lone ${kind} tree with room for a camera near ${stop.where}: try another --at or a smaller @dist=`);
  Object.assign(target, { x: view.player.x, z: view.player.z });
  await teleport(page, stop, target, view.player.yaw);
  await page.evaluate(`(${holdCamera})(window.__levi, ${JSON.stringify(view)})`);
  return view;
}

async function findPlace(page, stop, target) {
  const coords = /^(-?[\d.]+),(-?[\d.]+)$/.exec(stop.where);
  if (coords) [target.x, target.z] = [Number(coords[1]), Number(coords[2])];
  else {
    if (!PLACES[stop.where]) throw new Error(`unknown place "${stop.where}": ${Object.keys(PLACES).join(", ")} or x,z`);
    const p = await page.evaluate(`(${PLACES[stop.where]})(window.__levi)`);
    [target.x, target.z] = Array.isArray(p) ? p : [p.x, p.z];
  }
}

async function goOutdoors(page, stop, target) {
  await findPlace(page, stop, target);
  await teleport(page, stop, target, stop.yaw ?? num(opt.yaw) ?? 0);
}

async function teleport(page, stop, target, yaw) {
  await page.evaluate(({ x, z, yaw }) => window.__levi.commands.push({ type: "teleport", x, z, yaw }), { ...target, yaw });
  const arrived = await untilTrue(page, ({ x, z }) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, target, 10000);
  if (arrived) return;
  const at = await page.evaluate(() => ({ x: +window.__levi.state.player.x.toFixed(1), z: +window.__levi.state.player.z.toFixed(1) }));
  // whoever lands inside a house or a rock is pushed out of it by the game, to the nearest free point
  if (Math.hypot(at.x - target.x, at.z - target.z) > PUSHED_OUT_M) throw new Error(`the player never reached ${stop.where}, but stands at ${at.x},${at.z}`);
  console.error(`look: something solid stands at ${stop.where}, so the player stands at the nearest free point, ${at.x},${at.z}`);
  Object.assign(target, at);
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

class NoEntry extends Error {}

const followPlayer = (page, on) =>
  page.evaluate((on) => {
    window.__levi.rig.autoFollow = on;
  }, on);

const ROADS_SETTLE_MS = 10_000;
const FIRST_DATE = pictures[0].date;
const pages = [];
const homes = new WeakMap();
// the turns of both sides, which one page plays with --switch, and two minutes for the steps before
const CROWD_SECONDS = 120 + (playedFrames(TURNS) * SEED_STEP_MS) / 1000;
const scenes = new WeakMap();
async function setScene(page, { date, time, weather }) {
  const scene = scenes.get(page);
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

async function drawForPrint(page) {
  const held = await page.evaluate(() => "__e2eDraw" in window && ((window.__e2eDraw = 1), true));
  // where the game draws by itself, the first frame waited for may run before the game's own
  if (!held) return frames(page, 2);
  // an open menu or phone halves the game's frame rate, so one seeded frame may be skipped
  if (!(await untilTrue(page, () => window.__e2eDraw === 0, null, 120000))) throw new Error("--print: no frame was drawn");
}

const evaluateStep = (page, code) =>
  page.evaluate(async (c) => {
    const result = new Function("L", `return (${c});`)(window.__levi);
    return await (window.__seed ? window.__seed.during(result) : result);
  }, code);

async function runSteps(page, codes, stop) {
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
    if (PRINT.test(code)) {
      await drawForPrint(page);
      const value = await evaluateStep(page, code.replace(PRINT, ""));
      console.log(JSON.stringify({ print: value ?? null, stop: stop.label }));
      continue;
    }
    const r = await evaluateStep(page, code);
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

async function meshesLeftOut(page, stop) {
  const view = await page.evaluate(() => window.__pictureView.report());
  if (view.missing.length) throw new Error(`no mesh called ${view.missing.join(", ")} at ${stop.where}; names there: ${view.names.join(", ")}`);
  return view.hidden ? { hidden: view.hidden } : {};
}

async function drawPicture(page, { shot, crop, film, cam = null, last = null }, stop) {
  const name = `${shot}${stops.length > 1 ? `-${stop.label}` : ""}`;
  if (film) {
    const file = path.join(outDir, `${name}.jpg`);
    const camera = await filmCamera(page, file, film);
    return { line: { film: file, ...(await meshesLeftOut(page, stop)), ...camera }, result: null };
  }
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
  const player = await page.evaluate(() => (({ player: { x, z }, interior }) => ({ x, z, indoors: !!interior }))(window.__levi.state));
  const warning = farCamWarning(name, cam, player);
  if (warning) console.error(warning);
  const file = path.join(outDir, `${name}.png`);
  const hidden = await meshesLeftOut(page, stop);
  const png = await page.screenshot({ path: file, timeout: 30000 * SLACK, ...(crop ? { clip: crop.clip } : {}) });
  // a crop may rightly be one flat wall
  const flat = crop ? null : await singleColour(page, png);
  const blank = flat && (await page.evaluate(() => window.__levi.camera.position.toArray().map((v) => +v.toFixed(1))));
  const drawn = await page.evaluate(() => (({ calls, triangles }) => ({ calls, triangles }))(window.__levi.renderer.info.render));
  if (flat) failed = true;
  const error = flat ? { error: `the picture is a single colour (rgb ${flat}), camera at ${blank}` } : {};
  return { line: { shot: file, ...hidden, ...drawn, ...error }, result };
}

async function openGame(url) {
  const ctx = await browser.newContext(
    opt.phone
      ? { viewport: view, deviceScaleFactor: Number(opt.dpr || 2), isMobile: true, hasTouch: true }
      : { viewport: view, deviceScaleFactor: Number(opt.dpr || 1) },
  );
  const page = watchErrors(await ctx.newPage());
  pages.push(page);
  scenes.set(page, { date: FIRST_DATE, roadsAt: undefined, time: null, weather: null });
  // software WebGL keeps the page busy for tens of seconds at a time; Playwright's 30 s click limit then fails at Create
  page.setDefaultTimeout(120000 * SLOW);
  if (SOFTWARE && process.env.E2E_POINTER_LOCK !== "real") await page.addInitScript(fakePointerLock);
  // the quality setting, since automatic picks the low tier on software WebGL
  if (opt.gfx) await page.addInitScript((g) => localStorage.setItem("levisim.gfx", g), opt.gfx);
  if (opt.uncapped) await page.addInitScript(liftGameLimits);
  if (Number(opt.profile) > 0) await page.addInitScript(`(${watchHooks})(window)`);
  // without a limit software WebGL would draw the title screen without a pause, and the page would hear no click
  if (SEED !== null || opt.uncapped || (!opt.perf && !opt.roots)) await suppressDraws(page);
  if (SEED !== null) await seedPage(page, SEED, { silent: opt.trace !== null || !(opt.perf || opt.profile || COMPARES) });
  // the real sky over Levi would pull the held weather's daylight and wind away
  if (pictures.some((p) => p.weather)) await page.route("**/api/weather", (route) => route.fulfill({ status: 204 }));
  await page.goto(url);
  watch.at("loading the game");
  await waitTitle(page);
  watch.at("starting the trip");
  if (SEED === null) await startNew(page);
  if (!(SEED === null ? await skipIntro(page, { synthetic: opt.phone }) : await enterSeeded(page, { phone: opt.phone })))
    throw new Error("the HUD never came up");

  if (pictures.some((p) => p.weather)) await holdOffHappenings(page, ["aurora", "storm"]);
  await setScene(page, pictures[0]);
  homes.set(page, await page.evaluate(() => ({ dist: window.__levi.rig.dist, pitch: window.__levi.rig.pitch })));
  return { ctx, page };
}

/** The lone tree the player stands at, if the stop asks for one; throws a `NoEntry` for a venue that lets nobody in. */
async function goToStop(page, stop, target) {
  if (!(await leaveVenue(page, untilTrue))) throw new Error(`could not leave the venue before ${stop.where}`);
  let tree = null;
  await page.evaluate(`(${holdCamera})(window.__levi, null)`);
  if (stop.tree) tree = await goToTree(page, stop, target);
  else if (stop.venue) {
    const entered = await enterVenue(page, stop.where);
    if (entered !== true) throw new NoEntry(entered);
    Object.assign(target, await page.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z })));
  } else await goOutdoors(page, stop, target);
  await doorFadeOver(page, untilTrue);
  if (!tree) await aimCamera(page, stop, homes.get(page));
  if (CROWD !== null) await joinCrowd(page, crowdScript({ count: CROWD, centre: target, seconds: CROWD_SECONDS }));
  return tree;
}

async function settleAt(page, stop, target) {
  await goToStop(page, stop, target);
  for (const picture of pictures) {
    await setScene(page, picture);
    await runSteps(page, picture.do, stop);
    await frames(page, SETTLE);
    await settleShade(page);
  }
}

/** Two rounds in fresh pages: whichever page is opened first runs a little faster, so each side is first once. */
async function compareSides(address) {
  const urls = opt.switch === null ? { after: address(base), before: address(opt.against) } : { both: address(base) };
  const lines = stops.map((stop) => ({ stop: stop.label, x: 0, z: 0, low: opt.low, phone: opt.phone, rounds: [] }));
  for (const order of [Object.keys(urls), Object.keys(urls).reverse()]) {
    const opened = {};
    for (const side of order) opened[side] = await openGame(urls[side]);
    for (const [i, stop] of stops.entries()) {
      const target = { x: 0, z: 0 };
      watch.at(`going to ${stop.where} on both sides`);
      try {
        for (const side of order) await settleAt(opened[side].page, stop, target);
      } catch (e) {
        if (!(e instanceof NoEntry)) throw e;
        failed = true;
        lines[i].error = e.message;
        continue;
      }
      Object.assign(lines[i], { x: +target.x.toFixed(1), z: +target.z.toFixed(1) });
      watch.at(`measuring ${stop.where} by turns`);
      const { page: only } = opened.both ?? {};
      lines[i].rounds.push(await measureInTurns({ after: only ?? opened.after.page, before: only ?? opened.before.page }, { pairs: TURNS, name: opt.switch }));
      if (CROWD !== null) for (const { page } of Object.values(opened)) await crowdStillMoving(page);
    }
    // the page errors are read at the end, from what was heard while it was open
    for (const { ctx } of Object.values(opened)) await ctx.close();
  }
  for (const { rounds, ...line } of lines) console.log(JSON.stringify(line.error ? line : { ...line, ...combineRounds(rounds) }));
}

const watch = watchRun((error) => {
  console.log(JSON.stringify({ error }));
  // Playwright kills its browser when this process ends; a browser out of memory may never answer close()
  process.exit(1);
});
// the small headless browser hears no click while frames come without a pause; the full one does
const browser = await chromium.launch(opt.uncapped ? { args: [...GPU_ARGS, ...NO_DISPLAY_LIMIT], channel: "chromium" } : { args: GPU_ARGS });
let failed = false;
try {
  // a seeded page lives on a fixed day in January
  const date =
    FIRST_DATE || (opt.live && SEED !== null && !/(^|[?&])date=/.test(opt.query) ? new Date().toLocaleDateString("sv", { timeZone: "Europe/Helsinki" }) : "");
  const query = `&noairport&shadercheck${opt.low ? "&lowgfx=1" : ""}${opt.flags ? `&flags=${encodeURIComponent(opt.flags)}` : ""}${opt.style ? `&style=${encodeURIComponent(opt.style)}` : ""}${date ? `&date=${encodeURIComponent(date)}` : ""}${debugQuery(opt.query)}`;
  const address = (from) => `${from.replace(/\/$/, "")}/?debug${query}${opt.live ? "" : neutralQuery(query)}`;
  if (opt.title) {
    const errors = await titlePictures(browser, address(base), outDir);
    if (errors.length) console.log(JSON.stringify({ errors }));
    await browser.close();
    process.exit(errors.length ? 1 : 0);
  }
  if (COMPARES) await compareSides(address);
  const { ctx, page } = COMPARES ? {} : await openGame(address(base));
  for (const stop of COMPARES ? [] : stops) {
    const target = { x: 0, z: 0 };
    watch.at(`going to ${stop.where}`);
    let tree;
    try {
      tree = await goToStop(page, stop, target);
    } catch (e) {
      if (!(e instanceof NoEntry)) throw e;
      failed = true;
      console.log(JSON.stringify({ stop: stop.label, error: e.message }));
      continue;
    }
    let line;
    for (const picture of pictures) {
      if (line) console.log(JSON.stringify(line));
      watch.at(`${picture.shot ? `preparing picture ${picture.shot}` : "settling"} at ${stop.where}`);
      await setScene(page, picture);
      const codes = [...picture.do];
      const instant = opt.freeze && picture.shot && SETTLE === 0 && codes.length > 0 && !WAIT.test(codes.at(-1)) && !PRINT.test(codes.at(-1));
      const last = instant ? codes.pop() : null;
      const settle = async () => {
        await frames(page, instant ? 2 : SETTLE);
        if (SEED !== null) await settleShade(page);
      };
      // a film begins with what the steps set off
      if (picture.film) {
        await settle();
        await followPlayer(page, true);
      }
      const done = await runSteps(page, codes, stop);
      if (!picture.film) await settle();
      const seen = await page.evaluate((tree) => {
        const { camera, state, rig } = window.__levi;
        const r = (v) => +v.toFixed(1);
        if (tree) {
          const { x, z, height } = tree;
          return { tree: { x: r(x), z: r(z), height: r(height), dist: r(Math.hypot(camera.position.x - x, camera.position.z - z)) } };
        }
        const p = state.player;
        if (state.interior) return {};
        return { cam: +Math.hypot(camera.position.x - p.x, camera.position.z - p.z).toFixed(1), rig: +rig.dist.toFixed(1) };
      }, tree?.tree);
      if (picture.shot) watch.at(`drawing picture ${picture.shot} at ${stop.where}`);
      const taken = picture.shot ? await takePicture(page, { ...picture, last }, stop) : null;
      if (picture.film) await followPlayer(page, false);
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
    if (Number(opt.perf) > 0 || opt.roots || opt.draws || Number(opt.profile) > 0) watch.at(`measuring ${stop.where}`);
    if (Number(opt.perf) > 0) {
      // the frames before were not drawn: keep shader compiles and uploads out of the measured ones
      if ((SEED !== null || opt.uncapped) && SOFTWARE) {
        await page.evaluate(() => {
          window.__e2eDraw = 2;
          return window.__seed?.run(2);
        });
        if (SEED === null) await until(page, () => window.__e2eDraw === 0, null, 30000);
      }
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
              if ("__e2eDraw" in window) window.__e2eDraw = Number.POSITIVE_INFINITY;
              void window.__seed?.run(Number.POSITIVE_INFINITY);
              const { frameCap } = window.__levi;
              const due = frameCap?.due;
              let limit = null;
              if (due)
                frameCap.due = (now, fps) => {
                  limit = fps;
                  return due.call(frameCap, now, fps);
                };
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
                if ("__e2eDraw" in window) window.__e2eDraw = 0;
                if (due) delete frameCap.due;
                res({
                  frames: dt.length,
                  limit,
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
      if (opt.uncapped && line.limit > 0)
        console.error(
          `look: the game still held itself to ${line.limit} fps, as it does under an open menu, map or phone: these are not the frames' own times`,
        );
      line.limit = frameLimit(opt.uncapped, line.limit);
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
            if ("__e2eDraw" in window) window.__e2eDraw = Number.POSITIVE_INFINITY;
            void window.__seed?.run(Number.POSITIVE_INFINITY);
            const next = () => {
              const entry = roots.shift();
              if (!entry) {
                window.__seed?.pause();
                if ("__e2eDraw" in window) window.__e2eDraw = 0;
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
    if (opt.draws) line.draws = await drawsPerGroup(page);
    if (Number(opt.profile) > 0) {
      line.profile = await profileFrames(page, ctx, target, stop);
      await page.evaluate(() => window.__seed?.pause());
    }
    console.log(JSON.stringify(line));
    if (CROWD !== null) await crowdStillMoving(page);
  }
} catch (e) {
  failed = true;
  console.log(JSON.stringify({ error: String(e.message ?? e) }));
} finally {
  // an offline preview has no Worker, so its API calls fail with 502
  const errs = pages.flatMap((page) => realErrors(page, /Failed to load resource: the server responded with a status of 502/));
  if (errs.length) {
    failed = true;
    const isShader = (e) => /THREE\.WebGLProgram/.test(e);
    console.log(JSON.stringify({ errors: [...errs.filter(isShader), ...errs.filter((e) => !isShader(e))].slice(0, 5) }));
  }
  await browser.close();
  watch.stop();
}
process.exit(failed ? 1 : 0);
