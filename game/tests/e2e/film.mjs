// Film strips of the running game: the player on real keys or a villager, followed by the camera, or a place from a fixed one;
// see the look skill.
//   node tests/e2e/film.mjs <out dir> [--case villager --case "me@at=-1345,-1645,0&keys=0:W&angle=90"]... [--style kunta]... [--flags a,b]
//                           [--before <commit>]: the same strips from that commit too, above them in sheet-<style>.jpg
//                           [--gfx low]: on low graphics; [--low]: as a weak phone gets it
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { checkOut, imageTag, saveSheet, serveTree } from "./helpers/devPage.mjs";
import { besideCamera, CASES, CELL, checkSetup, readCase } from "./helpers/filmCase.mjs";
import { installFilm } from "./helpers/filmPage.mjs";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
import { enterSeeded, seedPage } from "./helpers/seededTrip.mjs";
import { GPU_ARGS, neutralQuery, realErrors, setClock, SOFTWARE, suppressDraws, waitTitle, watchErrors } from "./lib.mjs";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    case: { type: "string", multiple: true, default: Object.keys(CASES) },
    style: { type: "string", multiple: true, default: ["painted", "kunta"] },
    before: { type: "string" },
    flags: { type: "string", default: "" },
    gfx: { type: "string", default: "high" },
    low: { type: "boolean", default: false },
  },
});
const [out] = positionals;
if (!out) throw new Error('usage: node tests/e2e/film.mjs <out dir> [--case "villager@angle=180"]... [--style kunta]... [--flags a,b] [--before <commit>]');
if (!["low", "medium", "high"].includes(opt.gfx)) throw new Error(`--gfx ${opt.gfx} should be low, medium or high`);
const cases = opt.case.map(readCase);
const SETTLE_FRAMES = 150;
const OFFLINE = /Failed to load resource: the server responded with a status of 502/;

const run = (page, frames) => page.evaluate((n) => window.__seed.run(n), frames);

async function start(browser, { url, before }, style) {
  const page = watchErrors(await browser.newPage({ viewport: { width: CELL.width * 2, height: CELL.height * 2 } }));
  page.setDefaultTimeout(240000);
  // the commit before may not know a flag that this tree adds
  if (!before) page.on("console", (m) => m.text().startsWith("[flags] unknown") && page.errors.push(m.text()));
  if (SOFTWARE) await page.addInitScript(fakePointerLock);
  await page.addInitScript((gfx) => localStorage.setItem("levisim.gfx", gfx), opt.low ? "low" : opt.gfx);
  await suppressDraws(page);
  await seedPage(page, 1, { silent: true });
  const query = `&noairport&style=${encodeURIComponent(style)}${opt.flags ? `&flags=${encodeURIComponent(opt.flags)}` : ""}${opt.low ? "&lowgfx=1" : ""}`;
  await page.goto(`${url}/?debug${query}${neutralQuery(query)}`);
  await waitTitle(page);
  const styles = await page.evaluate(async () => {
    const { activeStyle, ART_STYLES } = await import("/src/art/styles.ts");
    return { active: activeStyle(), all: ART_STYLES.map((s) => s.id) };
  });
  if (styles.active !== style) throw new Error(`no art style "${style}": ${styles.all.join(", ")} or today`);
  if (!(await enterSeeded(page))) throw new Error("the game never began");
  await page.evaluate(`(${installFilm})(window)`);
  return page;
}

async function hold(page, held, wanted) {
  for (const code of held) if (!wanted.includes(code)) await page.keyboard.up(code);
  for (const code of wanted) if (!held.includes(code)) await page.keyboard.down(code);
  return wanted;
}

async function play(page, script, held, stops = [], each = undefined) {
  const last = stops.at(-1) ?? Math.max(0, ...script.keys());
  let at = 0;
  for (const next of [...new Set([...script.keys(), ...stops])].filter((n) => n <= last).sort((a, b) => a - b)) {
    if (next > at) await run(page, next - at);
    at = next;
    if (stops.includes(at)) await each(at);
    if (script.has(at)) held = await hold(page, held, script.get(at));
  }
  return held;
}

async function setUp(page, ask) {
  if (!ask.do) return;
  checkSetup(await page.evaluate((code) => window.__seed.during(new Function("L", `return (${code});`)(window.__levi)), ask.do));
}

/** Goes from place to place until one shows the person. */
async function findPlace(page, ask) {
  const why = [];
  for (const place of ask.places) {
    await page.evaluate((p) => window.__film.go(p), ask.who === "traffic" ? besideCamera(place, ask) : place);
    await run(page, SETTLE_FRAMES);
    let held = [];
    // a fixed camera counts its frames from `do`, so that a happening forced there is filmed from its start
    if (!ask.cam) {
      await setUp(page, ask);
      if (ask.do) await run(page, SETTLE_FRAMES);
      held = await play(page, ask.before, held);
    }
    const hides = await page.evaluate(([a, p]) => window.__film.pick(a, p), [ask, place]);
    if (!hides) {
      if (ask.cam) {
        await setUp(page, ask);
        held = await play(page, ask.before, held);
      }
      return held;
    }
    await hold(page, held, []);
    why.push(`${place.x},${place.z}: ${hides}`);
  }
  const hint = ask.cam ? "" : ". Try another place, angle or time, or clear=0";
  throw new Error(`${why.join("; ")}${hint}`);
}

async function shoot(page, ask) {
  await page.evaluate(() => window.__seed.reseed());
  await setClock(page, ask.time);
  await page.setViewportSize({ width: ask.cell.width * 2, height: ask.cell.height * 2 });
  let held = await findPlace(page, ask);
  const shots = Array.from({ length: ask.frames }, (_, i) => ask.from + ask.every * i);
  try {
    held = await play(page, ask.keys, held, shots, (at) => page.evaluate((s) => window.__film.draw(s), at / 60));
    return await page.evaluate(() => window.__film.strip());
  } finally {
    await hold(page, held, []);
    await page.evaluate(() => window.__film.stop());
  }
}

/** Every case of one tree in one style. A case that fails is left out and the rest still taken. */
async function film(side, style, dir) {
  const browser = await chromium.launch({ args: GPU_ARGS });
  mkdirSync(dir, { recursive: true });
  const strips = [];
  let page;
  const finish = async () => {
    const errors = realErrors(page, OFFLINE);
    if (errors.length) fail({ style, dir, errors });
    await page.close();
    page = undefined;
  };
  try {
    for (const [i, ask] of cases.entries()) {
      page ??= await start(browser, side, style);
      try {
        const { jpg, ...info } = await shoot(page, ask);
        strips[i] = path.join(dir, `${i + 1}-${ask.name}-${style}.jpg`);
        writeFileSync(strips[i], Buffer.from(jpg.split(",")[1], "base64"));
        console.log(JSON.stringify({ strip: strips[i], ...info }));
      } catch (e) {
        fail({ case: ask.spec, style, dir, error: e.message.split("\n")[0] });
      }
      // a setup or keys before the film leave their mark, such as skis on the feet or a contest entered
      if (ask.do || ask.before.size) await finish();
    }
    if (page) await finish();
  } finally {
    await browser.close();
  }
  return strips;
}

let failed = false;
function fail(why) {
  console.log(JSON.stringify(why));
  failed = true;
}
const plain = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const servers = [];
let old;
try {
  if (opt.before) old = checkOut(opt.before);
  const sides = [...(old ? [{ tree: old, sub: "before" }] : []), { sub: "" }];
  for (const side of sides) servers.push((side.server = await serveTree(side.tree)));
  const taken = await Promise.all(
    opt.style.map((style) => Promise.all(sides.map((side) => film({ url: side.server.url, before: side.sub !== "" }, style, path.join(out, side.sub))))),
  );
  const browser = await chromium.launch();
  for (const [i, style] of opt.style.entries()) {
    const rows = cases.map(({ spec }, k) => {
      const title = plain(spec) + (old ? `: before (${plain(opt.before)}), then after` : "");
      return `<p>${title}</p>${taken[i].map((strips) => (strips[k] ? imageTag(strips[k]) : "<p>no strip: see the log</p>")).join("")}`;
    });
    await saveSheet(browser, path.join(out, `sheet-${style}.jpg`), {
      width: Math.max(...cases.map((c) => c.cell.width * c.frames)),
      css: "p{margin:8px}img{display:block;margin-bottom:4px}",
      rows,
    });
  }
  await browser.close();
} catch (e) {
  fail({ error: e.message });
} finally {
  for (const server of servers) await server.close();
  old?.remove();
}
process.exit(failed ? 1 : 0);
