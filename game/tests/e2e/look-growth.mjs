// Memory growth: script heap, textures, GPU buffers and 2D canvases at the title screen, over a round of places and
// over a long run, with phone and computer settings. Exits 1 when a later round holds more than the first did.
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
  return row;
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
  // frames are drawn only on request, and textures arrive with the first draws of a place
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
  console.log(`\n${device}: MB held`);
  console.table(Object.fromEntries(rows.map(({ label, ...row }) => [label, row])));
  const total = (row) => COLUMNS.reduce((sum, c) => sum + row[c], 0);
  const grew = total(rows.at(-1)) - total(rows[1]);
  console.log(`${device}: grew ${grew} MB from round 1 to round ${ROUNDS} (limit ${LIMIT} MB)`);
  // without a Worker behind the build every api call fails
  const errors = realErrors(page, /Failed to load resource/);
  if (errors.length) console.log(JSON.stringify({ errors: errors.slice(0, 5) }));
  await browser.close();
  return grew <= LIMIT && !errors.length;
}

let ok = true;
for (const device of opt.device ? [opt.device] : ["computer", "phone"]) ok = (await run(device)) && ok;
process.exit(ok ? 0 : 1);
