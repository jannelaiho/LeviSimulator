// Fails when a change makes the game clearly heavier: draw calls, triangles, new objects a frame, textures and shapes held, and the
// download, in fixed scenes against tests/weight-limits.json. Counts only, never times: a busy machine moves new objects and the drive a little, which `noise` in helpers/weights.mjs allows for.
//   node tests/e2e/weight.mjs [--since <git ref>] [--main <git ref>] [--not-mine <file>]
// With --since it runs only when a file that can change a count differs from that commit; test:pr runs it so.
// Over a limit, it counts main too (--main, else where the branch left it): what main already had, or a step too small to tell from noise, is told, not failed,
// and --not-mine writes it to a file, one count to a line, for the summary of test:pr.
//   node tests/e2e/weight.mjs --against <git ref> [--scene "computer, square"]
// tells which functions make more new objects than in that version, and checks no limit.
import "./helpers/softwareOnly.mjs";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, devices } from "playwright";
import { preview } from "vite";
import { filesOf, pack } from "../helpers/packed.mjs";
import { functionNames } from "../helpers/functionNames.mjs";
import { canWeigh, excuse, excused, explain, growth, heavier, limitFor, loose, over, table, unwatched, whatGrew, whyBroken } from "../helpers/weights.mjs";
import { countGpu } from "./helpers/gpuHeld.mjs";
import { leftMainAt } from "./helpers/leftMain.mjs";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
import { enterSeeded, seedPage, untilSeeded } from "./helpers/seededTrip.mjs";
import { leaveOutDraws } from "./helpers/shaderWatch.mjs";
import { doorFadeOver, enterVenue, leaveVenue } from "./helpers/venueStop.mjs";
import { GPU_ARGS, neutralQuery, setClock, suppressDraws, waitTitle } from "./lib.mjs";

const { values: opt } = parseArgs({
  options: {
    since: { type: "string" },
    main: { type: "string" },
    "not-mine": { type: "string" },
    against: { type: "string" },
    scene: { type: "string" },
  },
});
const GAME = path.resolve(import.meta.dirname, "../..");
const REPO = path.dirname(GAME);
const FILE = "game/tests/weight-limits.json";
const SETTLE_FRAMES = 240;
const COMPILE_MS = 500;
const FRAMES = 60;
const TURNS = 4;
// what one function makes differs more between equal runs than the total does
const COMPARE_RUNS = 3;
const LEAST_SPEED = 5;
const SAMPLE_BYTES = 4096;
const SOUND_MS = 30_000;
const LONGEST_MS = 240_000;
// each look and each graphics level once: a browser for every pair of them would take twice as long
const DEVICES = {
  computer: {
    page: { viewport: { width: 1280, height: 720 } },
    level: "high",
    style: "painted",
    scenes: [
      { name: "square", at: "square" },
      { name: "slope", at: "frontslope" },
    ],
  },
  phone: {
    page: devices["iPhone 13 landscape"],
    level: "low",
    style: "kunta",
    scenes: [
      { name: "slope", at: "frontslope" },
      { name: "square at night", at: "square", time: "22:00" },
      { name: "bar", room: "v39" },
      { name: "driving", road: "Leviraitti", turns: 1 },
    ],
  },
};

const refuse = (why) => {
  console.error(`weight: ${why}`);
  process.exit(2);
};
if (opt.scene !== undefined) {
  const names = Object.entries(DEVICES).flatMap(([device, { scenes }]) => scenes.map((s) => `${device}, ${s.name}`));
  if (opt.against === undefined) refuse("--scene goes with --against: the limits are for all scenes");
  if (!names.includes(opt.scene)) refuse(`no scene "${opt.scene}", only ${names.map((s) => `"${s}"`).join(", ")}`);
  for (const [device, plan] of Object.entries(DEVICES)) {
    plan.scenes = plan.scenes.filter((s) => `${device}, ${s.name}` === opt.scene);
    if (!plan.scenes.length) delete DEVICES[device];
  }
}
if (opt.against !== undefined && (opt.since ?? opt.main ?? opt["not-mine"]) !== undefined) refuse("--against goes only with --scene");

const git = (...args) => execFileSync("git", ["-C", REPO, "-c", "core.quotePath=false", ...args], { encoding: "utf8" }).trim();

if (opt.since) {
  const from = git("merge-base", opt.since, "HEAD");
  const changed = `${git("diff", "--name-only", "--no-renames", from)}\n${git("ls-files", "--others", "--exclude-standard")}`.split("\n");
  const why = changed.find(canWeigh);
  if (!why) {
    console.log("weight: skipped, no changed file can make the game heavier");
    process.exit(0);
  }
  console.log(`weight: runs because of ${why}`);
}

const temp = mkdtempSync(path.join(tmpdir(), "levi-weight-"));
const children = new Set();
const cleanUp = () => {
  for (const child of children) child.kill("SIGKILL");
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  git("worktree", "prune");
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    cleanUp();
    process.exit(130);
  });

function run(command, args, cwd, what) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    children.add(child);
    let text = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (text += chunk));
    child.on("error", reject);
    child.on("close", (status) => {
      children.delete(child);
      if (status === 0) resolve();
      else reject(new Error(`${what} failed:\n${text.slice(-2000)}`));
    });
  });
}

const build = (root, dist) =>
  run(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build", "--bypass-lock", "--sourcemap", "hidden", "--logLevel", "warn", "--outDir", dist, "--emptyOutDir"],
    root,
    "the build",
  );

// runs in the page: `frames` frames of looking round in `turns` steps, and what was drawn in them
async function lookRound({ frames, turns }) {
  const { renderer, rig } = window.__levi;
  const from = rig.yaw;
  const sum = { draws: 0, triangles: 0 };
  for (let i = 0; i < turns; i++) {
    rig.yaw = from + (i * 2 * Math.PI) / turns;
    rig.snap();
    let left = frames / turns;
    const count = () => {
      sum.draws += renderer.info.render.calls;
      sum.triangles += renderer.info.render.triangles;
      if (--left > 0) requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
    await window.__seed.run(frames / turns);
  }
  rig.yaw = from;
  return sum;
}

/** The bytes allocated by the game's own lines, from a heap profile: { total, by: Map("chunk.js:line:column" -> bytes) }. */
function allocated(head) {
  const by = new Map();
  let total = 0;
  const walk = (node, caller) => {
    const f = node.callFrame;
    const at = f.url ? `${path.basename(f.url)}:${f.lineNumber}:${f.columnNumber}` : caller;
    total += node.selfSize;
    if (node.selfSize) by.set(at, (by.get(at) ?? 0) + node.selfSize);
    for (const child of node.children) walk(child, at);
  };
  walk(head, "");
  return { total, by };
}

async function standAt(page, where) {
  const to = await page.evaluate((where) => {
    const { world, commands, rig } = window.__levi;
    const spot = world.features.spawns.find((s) => s.id === where);
    const [x, z] = where === "square" ? [world.stats.square[0], world.stats.square[1] + 8] : [spot.x, spot.z];
    commands.push({ type: "teleport", x, z, yaw: 3.1 });
    Object.assign(rig, { yaw: 3.1, dist: 14, pitch: 0.1, autoFollow: false });
    return [x, z];
  }, where);
  const there = ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3;
  if (!(await untilSeeded(page, there, to, 15000))) throw new Error(`never got to ${where}`);
  await page.evaluate(() => window.__levi.rig.snap());
}

/** Puts the player in the nearest parked car, sets it at the start of the road and holds the throttle down from then on. */
async function driveAlong(page, name) {
  const car = await page.evaluate(() => {
    const { state, drive, commands } = window.__levi;
    const far = (t) => Math.hypot(t.x - state.player.x, t.z - state.player.z);
    const car = drive
      .takeables()
      .filter((t) => t.kind === "car")
      .reduce((a, b) => (far(a) <= far(b) ? a : b));
    commands.push({ type: "teleport", x: car.x + 2, z: car.z });
    commands.push({ type: "drive", cmd: { a: "enterProp", propId: car.id, kind: car.kind, x: car.x, z: car.z, yaw: car.yaw + Math.PI, color: car.color } });
    return car.id;
  });
  if (!(await untilSeeded(page, () => window.__levi.state.player.mode === "drive", null, 8000))) throw new Error(`could not get into the car ${car}`);
  await page.evaluate((name) => {
    const { state, world } = window.__levi;
    const road = world.features.roads.filter((r) => r.name === name && r.kind !== "path").reduce((a, b) => (a.points.length >= b.points.length ? a : b));
    const [[x, z], [nx, nz]] = road.points;
    Object.assign(
      state.drive.vehicles.find((v) => v.id === state.drive.current),
      { x, z, yaw: Math.atan2(-(nx - x), -(nz - z)) },
    );
  }, name);
  // what a car loads when it is first used arrives in real time, while the page's own clock stands still
  await page.evaluate(() => window.__seed.run(30));
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__seed.run(30));
  await page.keyboard.down("KeyW");
}

async function visit(page, { at, room, road, time, turns = TURNS }) {
  if (time) await setClock(page, time);
  if (room) {
    const entered = await enterVenue(page, room);
    if (entered !== true) throw new Error(`${room}: ${entered}`);
  } else {
    if (!(await leaveVenue(page, untilSeeded))) throw new Error("could not leave the room");
    await (road ? driveAlong(page, road) : standAt(page, at));
  }
  await doorFadeOver(page, untilSeeded);
  // round once first, so that nothing is built or sent for the first time while it is counted
  await page.evaluate(lookRound, { frames: SETTLE_FRAMES, turns });
  // the browser compiles busy code in real time on another thread, and until that code is in use it makes a new object for many a number it reads
  await page.waitForTimeout(COMPILE_MS);
  await page.evaluate(() => window.__seed.run(4));
  if (!road) return;
  const speed = await page.evaluate(() => {
    const { vehicles, current } = window.__levi.state.drive;
    return vehicles.find((v) => v.id === current)?.speed ?? 0;
  });
  if (!(Math.abs(speed) > LEAST_SPEED)) throw new Error(`${road}: the car goes only ${speed.toFixed(1)} m/s`);
}

/** Left alone, the game builds one sound every eighth of a second, from when the browser lets sound begin until after the first scene is counted. */
async function buildSounds(page) {
  const sound = () => page.evaluate(() => (window.__leviAudio.ready ? window.__leviAudio.state : "not built"));
  // asked from here, as the page's own timers stand still between frames
  const giveUp = Date.now() + SOUND_MS;
  let state = await sound();
  while (state !== "running") {
    if (Date.now() > giveUp) throw new Error(`the sound never began: ${state}`);
    await page.waitForTimeout(50);
    state = await sound();
  }
  await page.evaluate(() => {
    const { bank } = window.__leviAudio;
    while (bank.warm());
  });
}

/** Paths first asked for once the title screen showed; none in a version that does not mark that moment. */
function askedAfterTitle() {
  const at = performance.getEntriesByName("title", "mark")[0]?.startTime ?? Number.POSITIVE_INFINITY;
  return performance
    .getEntriesByType("resource")
    .filter((e) => e.startTime > at)
    .map((e) => new URL(e.name).pathname);
}

async function countOn(device, url, dist) {
  const { page: screen, level, style, scenes } = DEVICES[device];
  const browser = await chromium.launch({ args: [...GPU_ARGS, "--js-flags=--expose-gc"], channel: "chromium" });
  const errors = [];
  let tooLong = false;
  const late = setTimeout(() => {
    tooLong = true;
    void browser.close();
  }, LONGEST_MS);
  try {
    const context = await browser.newContext(screen);
    await context.addInitScript((level) => localStorage.setItem("levisim.gfx", level), level);
    const page = await context.newPage();
    page.setDefaultTimeout(LONGEST_MS);
    page.on("pageerror", (e) => errors.push(e.message));
    const asked = new Set();
    page.on("response", (r) => r.ok() && asked.add(new URL(r.url()).pathname));
    await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
    await page.addInitScript(fakePointerLock);
    await page.addInitScript(leaveOutDraws);
    await page.addInitScript(countGpu);
    await suppressDraws(page);
    await seedPage(page, 1);
    const query = "&noairport";
    await page.goto(`${url}/?debug${query}${neutralQuery(query)}&style=${style}`);
    await waitTitle(page);
    if (!(await enterSeeded(page, { phone: device === "phone" }))) throw new Error("the game never began");
    await buildSounds(page);
    await page.evaluate(() => {
      window.__e2eDraw = Number.POSITIVE_INFINITY;
      window.__leviWeather.force = { snow: 0, cloud: 0 };
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    const counts = {};
    const lines = {};
    for (const scene of scenes) {
      await visit(page, scene);
      if (scene === scenes[0]) {
        const later = new Set(await page.evaluate(askedAfterTitle));
        const weightOf = (paths) => {
          const files = paths.map((p) => path.join(dist, p === "/" ? "index.html" : decodeURIComponent(p))).filter(existsSync);
          return Math.round(files.reduce((sum, f) => sum + pack(f).length, 0) / 1000);
        };
        const before = weightOf([...asked].filter((p) => !later.has(p)));
        const whole = weightOf([...asked]);
        if (![...later].some((p) => /\/assets\/late-/.test(p))) throw new Error("the features that load after the title were asked for before it, or never");
        if (!(before > whole / 2 && before < whole)) throw new Error(`before the title: ${before} KB of ${whole} KB cannot be right`);
        counts[`${device}, before the title: download`] = before;
        counts[`${device}, first visit: download`] = whole;
      }
      await page.evaluate(() => globalThis.gc());
      await cdp.send("HeapProfiler.startSampling", {
        samplingInterval: SAMPLE_BYTES,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true,
      });
      const { draws, triangles } = await page.evaluate(lookRound, { frames: FRAMES, turns: scene.turns ?? TURNS });
      const { total, by } = allocated((await cdp.send("HeapProfiler.stopSampling")).profile.head);
      const name = `${device}, ${scene.name}`;
      counts[`${name}: draws`] = Math.round(draws / FRAMES);
      counts[`${name}: triangles`] = Math.round(triangles / FRAMES);
      counts[`${name}: objects`] = Math.round(total / FRAMES / 1024);
      lines[`${name}: objects`] = by;
    }
    const held = await page.evaluate(() => window.__held());
    counts[`${device}, after all scenes: textures`] = Math.round(held.tex / 1e6);
    counts[`${device}, after all scenes: shapes`] = Math.round(held.buf / 1e6);
    if (errors.length) throw new Error("the game threw errors");
    const none = Object.keys(counts).filter((name) => !(counts[name] > 0));
    if (none.length) throw new Error(`nothing was counted for ${none.join(", ")}`);
    return { counts, lines };
  } catch (e) {
    const why = whyBroken({ errors, late: tooLong && `${device}: not done after ${LONGEST_MS / 1000} s` });
    throw why ? new Error(why, { cause: e }) : e;
  } finally {
    clearTimeout(late);
    await browser.close();
  }
}

/** One more try when a browser breaks: a count that was taken is never taken again. */
async function countDevice(device, url, dist) {
  try {
    return await countOn(device, url, dist);
  } catch (e) {
    console.log(`weight: ${device}: counting once more: ${e.message.split("\n")[0]}`);
    return countOn(device, url, dist);
  }
}

async function countBuild(root, name, runs = 1) {
  const dist = path.join(temp, name);
  await build(root, dist);
  const server = await preview({ root, configFile: false, logLevel: "silent", build: { outDir: dist }, preview: { host: "127.0.0.1", port: 0 } });
  try {
    const url = `http://127.0.0.1:${server.httpServer.address().port}`;
    const taken = [];
    for (let run = 0; run < runs; run++) {
      const each = await Promise.all(Object.keys(DEVICES).map((device) => countDevice(device, url, dist)));
      taken.push({ counts: Object.assign({}, ...each.map((e) => e.counts)), lines: Object.assign({}, ...each.map((e) => e.lines)) });
    }
    const { counts, lines } = taken.at(-1);
    counts["whole build: download"] = Math.round(filesOf(dist).reduce((sum, f) => sum + pack(f).length, 0) / 1000);
    const names = namer(dist);
    return {
      counts,
      scenes: Object.keys(lines),
      made: (scene) => taken.map((run) => summed(run.lines[scene], names.byFunction)),
      busiest: (scene) => listed(summed(lines[scene], names.byLine)),
    };
  } finally {
    await server.close();
  }
}

async function countVersion(ref, name, runs) {
  const sha = git("rev-parse", "--verify", `${ref}^{commit}`);
  const tree = path.join(temp, `${name}-tree`);
  git("worktree", "add", "--quiet", "--detach", tree, sha);
  const root = path.join(tree, "game");
  // With the packages of this change, the other version would hold what an upgrade adds. Vite's preview has set NODE_ENV to production by now,
  // and npm then leaves out Vite itself unless told.
  const lock = (dir) => readFileSync(path.join(dir, "package-lock.json"), "utf8");
  if (lock(root) === lock(GAME)) symlinkSync(path.join(GAME, "node_modules"), path.join(root, "node_modules"));
  else await run("npm", ["ci", "--include=dev", "--ignore-scripts", "--no-audit", "--no-fund"], root, `npm ci for ${name}`);
  return countBuild(root, name, runs);
}

/** Says where in the source a place of a built script comes from: by file and line, or by file and the function that begins there. */
function namer(dist) {
  const maps = new Map();
  const functions = new Map();
  const origin = (at) => {
    const [chunk, line, column] = at.split(":");
    const file = path.join(dist, "assets", `${chunk}.map`);
    if (!maps.has(chunk)) maps.set(chunk, existsSync(file) ? new SourceMap(JSON.parse(readFileSync(file, "utf8"))) : null);
    const map = maps.get(chunk);
    const from = map?.findEntry(Number(line), Number(column));
    if (!from?.originalSource) return null;
    const name = from.originalSource.replace(/^.*?(?=(game|places)\/)/, "").replace(/^.*node_modules\//, "");
    return { map, source: from.originalSource, file: name, line: from.originalLine, column: from.originalColumn };
  };
  // the hash in the name of a built script differs between two versions
  const unknown = (at) => at.replace(/-[\w-]{8}\.js:.*/, ".js") || "the browser itself";
  return {
    byLine: (at) => {
      const from = origin(at);
      return from ? `${from.file}:${from.line + 1}` : unknown(at);
    },
    byFunction: (at) => {
      const from = origin(at);
      if (!from) return unknown(at);
      if (!functions.has(from.source)) {
        const { sources, sourcesContent } = from.map.payload;
        functions.set(from.source, functionNames(from.file, sourcesContent[sources.indexOf(from.source)]));
      }
      const name = functions.get(from.source)(from.line, from.column);
      return name ? `${from.file}: ${name}` : from.file;
    },
  };
}

/** The bytes of a count as KB a frame, added up under the names that `nameOf` gives. */
function summed(by, nameOf) {
  const sums = new Map();
  for (const [at, bytes] of by) {
    const name = nameOf(at);
    sums.set(name, (sums.get(name) ?? 0) + bytes / FRAMES / 1024);
  }
  return sums;
}

const listed = (sums, top = 5) =>
  [...sums]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([where, kb]) => `${where} ${Math.round(kb)} KB`)
    .join(", ");

async function compare(ref) {
  const before = await countVersion(ref, "before", COMPARE_RUNS);
  const now = await countBuild(GAME, "now", COMPARE_RUNS);
  for (const scene of now.scenes) console.log(`\n${growth(scene.replace(/: objects$/, ""), before.made(scene), now.made(scene), ref)}`);
  console.log(`\nweight: means of ${COMPARE_RUNS} runs; "?" marks a growth no larger than the difference between runs`);
}

if (opt.against !== undefined) {
  let compared = false;
  try {
    await compare(opt.against);
    compared = true;
  } catch (e) {
    console.log(`weight: FAILED: the two versions could not be compared: ${e.stack}`);
  } finally {
    cleanUp();
  }
  process.exit(compared ? 0 : 1);
}

let failed = true;
try {
  const text = readFileSync(path.join(REPO, FILE), "utf8");
  const limits = JSON.parse(text);
  const { counts, scenes, made, busiest } = await countBuild(GAME, "branch");
  console.log(table(limits, counts));
  const missing = unwatched(limits, counts);
  for (const m of missing) console.log(`weight: FAILED: ${m}; in ${FILE} a line reads  "<name>": <limit>`);
  for (const name of Object.keys(counts).filter((c) => !(limits[c] > 0))) console.log(`  ${JSON.stringify(name)}: ${limitFor(name, counts[name])},`);
  const high = over(limits, counts);
  let mine = high;
  let main;
  let mainMade;
  if (high.length) {
    console.log(`weight: ${high.length} over the limit; counting main as well, to see what this change adds`);
    try {
      ({ counts: main, made: mainMade } = await countVersion(opt.main ?? leftMainAt(REPO, "HEAD", null), "main"));
      mine = heavier(high, counts, main);
    } catch (e) {
      console.log(`weight: main could not be counted, so every count over its limit is held against this change: ${e.message}`);
    }
  }
  const notMine = high.filter((name) => !mine.includes(name));
  if (opt["not-mine"]) writeFileSync(opt["not-mine"], notMine.map((name) => `${excused(name, { limits, counts, main })}\n`).join(""));
  for (const name of high) {
    const own = mine.includes(name);
    console.log(`weight: ${own ? "FAILED" : excuse(name, { limits, counts, main })}: ${explain(name, { limits, counts, main, text, file: FILE })}`);
    if (!own || !scenes.includes(name)) continue;
    console.log(`  most come from ${busiest(name)}`);
    if (!mainMade) continue;
    const more = whatGrew(mainMade(name), made(name), 5).map((g) => `${g.name} +${Math.round(g.more)} KB`);
    console.log(`  what grew most since main: ${more.join(", ")}`);
  }
  failed = missing.length > 0 || mine.length > 0;
  if (!failed) {
    const lower = loose(limits, counts);
    if (lower.length) console.log(`weight: the game has become lighter, so these lines of ${FILE} can be lowered:\n  ${lower.join("\n  ")}`);
    console.log("weight: OK");
  }
} catch (e) {
  console.log(`weight: FAILED: the game could not be weighed: ${e.stack}`);
} finally {
  cleanUp();
}
process.exit(failed ? 1 : 0);
