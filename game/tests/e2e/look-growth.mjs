// Memory growth: script heap, textures, GPU buffers and 2D canvases at the title screen and over rounds of places, then
// GPU buffers and vertex arrays over repeated throws, a dropped drink, a car taken and left and the mölkky pins, with
// phone and computer settings. Exits 1 when a later round holds more than an earlier one did.
//   sh tests/e2e/gate.sh node tests/e2e/look-growth.mjs <url> [--device phone|computer] [--rounds 2] [--limit MB]
//                                                       [--style painted|kunta] [--high]
import { parseArgs } from "node:util";
import { chromium, devices } from "playwright";
import { countGpu } from "./helpers/gpuHeld.mjs";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
import {
  GPU_ARGS,
  leaveAirport,
  neutralQuery,
  realErrors,
  resumeGame,
  seedCharacter,
  SLACK,
  SOFTWARE,
  suppressDraws,
  until,
  waitTitle,
  watchErrors,
} from "./lib.mjs";
import { checkStyle } from "./look-styles.mjs";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    device: { type: "string" },
    rounds: { type: "string", default: "2" },
    limit: { type: "string", default: "60" },
    style: { type: "string" },
    high: { type: "boolean", default: false },
  },
});
const base = positionals[0]?.replace(/\/$/, "");
if (!base) throw new Error("usage: node tests/e2e/look-growth.mjs <url> [--device phone|computer] [--rounds N] [--limit MB] [--style S] [--high]");
if (opt.style !== undefined) checkStyle(opt.style);
const ROUNDS = Math.max(2, Number(opt.rounds));
const LIMIT = Number(opt.limit);
const DEVICES = { phone: devices["iPhone 13 landscape"], computer: { viewport: { width: 1280, height: 720 } } };

const MB = 1048576;
const COLUMNS = ["heap", "tex", "buf", "canvas"];

async function measure(page, cdp, label) {
  await page.evaluate(() => (window.__e2eDraw = 2));
  await page.waitForTimeout(1500);
  for (let i = 0; i < 3; i++) await cdp.send("HeapProfiler.collectGarbage");
  const heap = await cdp.send("Runtime.getHeapUsage");
  const gpu = await page.evaluate(() => window.__held());
  const row = { label, heap: heap.usedSize + (heap.backingStorageSize ?? 0), ...gpu };
  for (const c of COLUMNS) row[c] = Math.round(row[c] / MB);
  row.vao = await vertexArrays(cdp);
  return row;
}

// only living ones: renderer.info.memory also counts shapes the browser has already freed
async function vertexArrays(cdp) {
  const objectGroup = "growth";
  const proto = await cdp.send("Runtime.evaluate", { expression: "WebGLVertexArrayObject.prototype", objectGroup });
  const { objects } = await cdp.send("Runtime.queryObjects", { prototypeObjectId: proto.result.objectId, objectGroup });
  const count = await cdp.send("Runtime.callFunctionOn", {
    objectId: objects.objectId,
    functionDeclaration: "function () { return this.length; }",
    returnByValue: true,
  });
  await cdp.send("Runtime.releaseObjectGroup", { objectGroup });
  return count.result.value;
}

const PLACES = ["square", "frontslope", "summit", "village road", "bar", "restaurant", "phone"];

async function visit(page, place) {
  await page.evaluate(() => {
    const L = window.__levi;
    L.phone.close();
    if (L.state.interior) L.commands.push({ type: "leave" });
  });
  // a command runs on the next step of the game
  if (!(await until(page, () => !window.__levi.state.interior, null, 10000))) throw new Error(`visit ${place}: still indoors`);
  const failed = await page.evaluate(async (place) => {
    const L = window.__levi;
    const f = L.world.features;
    if (place === "phone") {
      for (const app of ["home", "feed", "guide", "tours", "achv"]) L.phone.open(app);
      return L.phone.isOpen ? null : "the phone would not open";
    }
    if (place === "bar" || place === "restaurant") {
      const venue = f.venues.find((v) => v.kind === place && v.door);
      const entered = venue ? await L.setup.interior(venue.id) : `no ${place} in this world`;
      return entered === true ? null : entered;
    }
    const spawn = f.spawns.find((s) => s.id === place);
    const road = f.roads.filter((r) => r.name).sort((a, b) => b.points.length - a.points.length)[0];
    const [x, z] = spawn ? [spawn.x, spawn.z] : place === "square" ? L.world.stats.square : road.points[road.points.length >> 1];
    L.commands.push({ type: "teleport", x, z });
    return null;
  }, place);
  if (failed) throw new Error(`visit ${place}: ${failed}`);
  await visitSettled(page);
}

const THROWN = ["bottle", "chair", "pan", "shovel"];
const WARMUP = 3;
const AGAIN = 3;
// room for what else is first drawn meanwhile, such as a passer-by
const MORE_BUFFERS = 120;
const MORE_VERTEX_ARRAYS = 40;
// a drink or a car is only a few shapes, so one a repeat would leak less than the limits
const DRINKS = 6;
const CARS = 3;

// by frames, not time: a slow machine would otherwise let a thing fly past without ever drawing it
const drawn = (page, frames) =>
  page.evaluate(
    (n) =>
      new Promise((done) => {
        const next = () => (n-- > 0 ? requestAnimationFrame(next) : done());
        next();
      }),
    frames,
  );

// standing beside the square, away from people who would fight back
async function stepAside(page) {
  await page.evaluate(() => {
    const L = window.__levi;
    const [x, z] = L.world.stats.square;
    L.commands.push({ type: "teleport", x: x + 20, z: z + 20, yaw: 1 });
  });
  const there = await until(
    page,
    () => {
      const L = window.__levi;
      const [x, z] = L.world.stats.square;
      return Math.hypot(L.state.player.x - x - 20, L.state.player.z - z - 20) < 3;
    },
    null,
    60000,
  );
  if (!there) throw new Error("never got beside the square");
}

async function throwThings(page) {
  for (const weapon of THROWN) {
    await page.evaluate((w) => {
      const L = window.__levi;
      if (L.state.brawl) L.state.brawl.heat = 0;
      L.commands.push({ type: "crime", cmd: { a: "take", w } });
    }, weapon);
    const ready = await until(page, (w) => window.__levi.state.crime?.weapon?.id === w && window.__leviThrow.debug().wind === null, weapon, 60000);
    if (!ready) throw new Error(`throw: the ${weapon} never came to hand`);
    await drawn(page, 2);
    const before = await page.evaluate(() => window.__leviThrow.stats.thrown);
    await page.keyboard.down("KeyR");
    await drawn(page, 2);
    await page.keyboard.up("KeyR");
    if (!(await until(page, (n) => window.__leviThrow.stats.thrown > n, before, 60000))) throw new Error(`throw: the ${weapon} never left the hand`);
    await drawn(page, 5);
  }
  await page.evaluate(() => {
    const s = window.__levi.state;
    s.crime.ground = [];
    if (s.brawl) s.brawl.heat = 0;
  });
}

// the drink stays hidden until the hand reaches the snow
const drinkShows = (page, shows) =>
  until(
    page,
    (want) => {
      let seen = false;
      window.__levi.scene.traverseVisible((o) => (seen ||= !!o.userData.drink));
      return seen === want;
    },
    shows,
    60000,
  );

async function dropDrink(page) {
  const held = await page.evaluate(() => window.__levi.setup.hold("beer"));
  if (held !== true) throw new Error(`drink: ${held}`);
  await drawn(page, 5);
  await page.evaluate(() => window.__levi.commands.push({ type: "carry", cmd: { a: "drop", put: true } }));
  if (!(await drinkShows(page, true))) throw new Error("drink: never showed in the snow");
  await drawn(page, 2);
  await page.evaluate(() => (window.__levi.state.carry.ground = []));
  if (!(await drinkShows(page, false))) throw new Error("drink: never cleared from the snow");
}

async function takeCar(page) {
  const taken = await page.evaluate(() => window.__levi.setup.vehicle("car"));
  if (taken !== true) throw new Error(`car: ${taken}`);
  if (!(await until(page, () => window.__levi.state.player.mode === "drive", null, 60000))) throw new Error("car: never got in");
  await drawn(page, 5);
  await page.evaluate(() => {
    const L = window.__levi;
    for (const v of L.state.drive.vehicles) v.speed = v.vx = v.vz = 0;
    L.commands.push({ type: "drive", cmd: { a: "exit" } });
  });
  if (!(await until(page, () => window.__levi.state.player.mode === "walk", null, 60000))) throw new Error("car: never got out");
  await drawn(page, 5);
  // left cars stay where they are, so without this each round would add one
  await page.evaluate(() => {
    const s = window.__levi.state;
    s.drive.vehicles = s.drive.vehicles.filter((v) => v.fixture);
    if (s.brawl) s.brawl.heat = 0;
  });
}

const molkkyIn = (page, phase) => until(page, (p) => window.__levi.minigames.molkky.phase === p, phase, 60000);

// starting a game stands the pins up anew, and so does leaving it
async function setUpPins(page) {
  await page.evaluate(() => {
    const L = window.__levi;
    const { x, z } = L.minigames.molkky.spot;
    L.commands.push({ type: "teleport", x, z });
  });
  const there = await until(
    page,
    () => {
      const L = window.__levi;
      const { x, z } = L.minigames.molkky.spot;
      return Math.hypot(L.state.player.x - x, L.state.player.z - z) < 1;
    },
    null,
    60000,
  );
  if (!there) throw new Error("mölkky: never got to the pitch");
  await drawn(page, 3);
  for (const [key, phase] of [
    ["KeyE", "pick"],
    ["Digit1", "aim"],
  ]) {
    await page.keyboard.press(key, { delay: 100 });
    if (!(await molkkyIn(page, phase))) throw new Error(`mölkky: ${key} did not lead to ${phase}`);
    await drawn(page, 5);
  }
  await page.keyboard.press("Escape", { delay: 100 });
  if (!(await molkkyIn(page, "idle"))) throw new Error("mölkky: the game would not end");
  await drawn(page, 5);
}

async function useThings(page) {
  // the same shapes are drawn into a small picture, many times faster without a graphics card
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 180 });
  await page.evaluate(() => (window.__e2eDraw = 1e6));
  await stepAside(page);
  await throwThings(page);
  for (let i = 0; i < DRINKS; i++) await dropDrink(page);
  for (let i = 0; i < CARS; i++) await takeCar(page);
  await setUpPins(page);
  await drawn(page, 2);
  await page.evaluate(() => (window.__e2eDraw = 0));
  await page.setViewportSize(size);
}

// frames are drawn only on request, and textures arrive with the first draws of a place
async function visitSettled(page) {
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => (window.__e2eDraw = 1));
    await page.waitForTimeout(1500);
  }
}

async function run(device) {
  const browser = await chromium.launch({ args: [...GPU_ARGS, "--enable-precise-memory-info"] });
  const page = watchErrors(await (await browser.newContext({ ...DEVICES[device] })).newPage());
  page.setDefaultTimeout(120000 * SLACK);
  if (SOFTWARE) await page.addInitScript(fakePointerLock);
  await suppressDraws(page);
  await page.addInitScript(countGpu);
  // the Create button times out on high graphics in a cloud session
  await seedCharacter(page, "Kasvu");
  const cdp = await page.context().newCDPSession(page);
  const query = `${opt.high ? "" : "&lowgfx=1"}${opt.style ? `&style=${encodeURIComponent(opt.style)}` : ""}&noairport`;
  await page.goto(`${base}/?debug${query}${neutralQuery(query)}`);
  await waitTitle(page);
  const rows = [await measure(page, cdp, "title")];
  await resumeGame(page);
  await leaveAirport(page);
  for (let round = 1; round <= ROUNDS; round++) {
    for (const place of PLACES) await visit(page, place);
    await visit(page, "square");
    rows.push(await measure(page, cdp, `round ${round}`));
  }
  await stepAside(page);
  await visitSettled(page);
  // the first few draw each kind of thing for the first time
  for (let i = 0; i < WARMUP; i++) await useThings(page);
  const used = [await measure(page, cdp, "used")];
  for (let i = 1; i <= AGAIN; i++) {
    await useThings(page);
    used.push(await measure(page, cdp, `used ${i} more`));
  }
  rows.push(...used);
  console.log(`\n${device}: MB held, and the number of GPU buffers and vertex arrays`);
  console.table(Object.fromEntries(rows.map(({ label, ...row }) => [label, row])));
  const total = (row) => COLUMNS.reduce((sum, c) => sum + row[c], 0);
  const grew = total(rows[ROUNDS]) - total(rows[1]);
  console.log(`${device}: grew ${grew} MB from round 1 to round ${ROUNDS} (limit ${LIMIT} MB)`);
  const buffers = used.at(-1).buffers - used[0].buffers;
  const vaos = used.at(-1).vao - used[0].vao;
  console.log(
    `${device}: ${buffers} more GPU buffers (limit ${MORE_BUFFERS}) and ${vaos} more vertex arrays (limit ${MORE_VERTEX_ARRAYS}) after using things ${AGAIN} more times`,
  );
  // without a Worker behind the build every api call fails
  const errors = realErrors(page, /Failed to load resource/);
  if (errors.length) console.log(JSON.stringify({ errors: errors.slice(0, 5) }));
  await browser.close();
  return grew <= LIMIT && buffers <= MORE_BUFFERS && vaos <= MORE_VERTEX_ARRAYS && !errors.length;
}

let ok = true;
for (const device of opt.device ? [opt.device] : ["computer", "phone"]) ok = (await run(device)) && ok;
process.exit(ok ? 0 : 1);
