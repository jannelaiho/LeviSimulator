// Pictures of rooms, drawn by the game's own render passes without starting the game (about a second each); see the look skill.
//   node tests/e2e/rooms.mjs <out dir> --room v12 --room "v40@hour=23&from=0,2,2&to=0,2,-7" [--gfx high,low] [--phone] [--style kunta]... [--empty] [--size 800x450] [--flags a,b]
//                            [--perf]: then print the milliseconds a drawn frame of each room takes
//                            [--before <commit>]: the same rooms from that commit too, beside them in sheet-<style>.png
//   --phone builds the rooms as a phone does (fewer sides, parts left out), on low graphics unless --gfx says otherwise
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { checkOut, imageTag, saveSheet, withDevPage } from "./helpers/devPage.mjs";
import { GPU_ARGS, SOFTWARE } from "./lib.mjs";
import { checkStyle } from "./look-styles.mjs";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    room: { type: "string", multiple: true },
    gfx: { type: "string" },
    phone: { type: "boolean", default: false },
    style: { type: "string", multiple: true },
    before: { type: "string" },
    size: { type: "string", default: "800x450" },
    flags: { type: "string", default: "" },
    empty: { type: "boolean", default: false },
    perf: { type: "boolean", default: false },
  },
});
const [out] = positionals;
if (!out || !opt.room)
  throw new Error(
    'usage: node tests/e2e/rooms.mjs <out dir> --room "v12@from=2,1.9,4&to=-1,1.2,-3" [--gfx high,low] [--phone] [--style kunta]... [--empty] [--size 800x450] [--flags a,b] [--perf] [--before <commit>]',
  );
for (const style of opt.style ?? []) checkStyle(style);
const [width, height] = opt.size.split("x").map(Number);

const styles = opt.style ?? [""];
const tiers = (opt.gfx ?? (opt.phone ? "low" : "high")).split(",");
const device = opt.phone ? "-phone" : "";

/** Runs `use` on the room gallery of the game tree (this one without `tree`) in one style and returns its answer. */
async function onRooms(tree, style, use) {
  const query = new URLSearchParams({ ...(style && { style }), ...(opt.flags && { flags: opt.flags }), ...(opt.phone && { lowgfx: "1" }) });
  const { answer, errors } = await withDevPage({ browser, ...tree, url: `rooms.html?${query}`, viewport: { width, height } }, use);
  if (errors.length) {
    console.log(JSON.stringify({ errors }));
    failed = true;
  }
  return answer;
}

/** Every room asked for on every tier: its id and the query that draws it. */
const asks = tiers.flatMap((tier) =>
  opt.room.map((spec, i) => {
    const at = spec.indexOf("@");
    const room = at < 0 ? spec : spec.slice(0, at);
    const query = `room=${room}&gfx=${tier}${opt.empty ? "&people=0" : ""}${at < 0 ? "" : `&${spec.slice(at + 1)}`}`;
    return { n: i + 1, room, tier, query };
  }),
);

/** Draws every room in one style; returns the shots' paths. */
function shoot(tree, style, dir) {
  return onRooms(tree, style, async (page) => {
    const shots = [];
    mkdirSync(dir, { recursive: true });
    for (const { n, room, tier, query } of asks) {
      const { info, png } = await page.evaluate((q) => ({ info: window.__rooms.draw(q), png: window.__rooms.png() }), query);
      const shot = path.join(dir, `${n}-${room}-${tier}${device}${styles.length > 1 ? `-${style}` : ""}.png`);
      writeFileSync(shot, Buffer.from(png.split(",")[1], "base64"));
      shots.push(shot);
      console.log(JSON.stringify({ shot, ...info }));
    }
    return shots;
  });
}

/** Milliseconds a frame of the room now on the page, over `frames` draws. Timed from here: the page's clock stands still. */
async function frameMs(page, frames) {
  const start = performance.now();
  await page.evaluate((count) => {
    const { scene, camera, gfx } = window.__rooms;
    const gl = document.querySelector("canvas").getContext("webgl2");
    const pixel = new Uint8Array(4);
    for (let i = 0; i < count; i++) {
      gfx.render(scene, camera, false);
      // waits for the graphics card to finish the frame
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
  }, frames);
  return (performance.now() - start) / frames;
}

const ROUNDS = 5;
const ROUND_MS = 300;

/** Prints each room's lowest time a frame of a few rounds; the trees take turns, so a slow spell of the machine falls on both. */
async function time(sides, style, pages = []) {
  if (pages.length < sides.length) return onRooms(sides[pages.length].tree, style, (page) => time(sides, style, [...pages, page]));
  for (const { room, tier, query } of asks) {
    const frames = [];
    for (const page of pages) {
      await page.evaluate((q) => void window.__rooms.draw(q), query);
      await frameMs(page, 1);
      frames.push(Math.min(200, Math.max(3, Math.ceil(ROUND_MS / (await frameMs(page, 3))))));
    }
    const best = pages.map(() => Number.POSITIVE_INFINITY);
    for (let round = 0; round < ROUNDS; round++) for (const [i, page] of pages.entries()) best[i] = Math.min(best[i], await frameMs(page, frames[i]));
    const ms = Object.fromEntries(sides.map((side, i) => [side.ms, Math.round(best[i] * 100) / 100]));
    console.log(JSON.stringify({ room, gfx: tier + device, ...(style && { style }), ...ms, ...(SOFTWARE && { software: true }) }));
  }
}

/** Before on the left, after on the right, one row a picture. */
async function sheet(before, after, file) {
  const rows = after.map((shot, i) => `<p>${path.basename(shot, ".png")}</p><div>${imageTag(before[i])}${imageTag(shot)}</div>`);
  await saveSheet(browser, file, {
    width: width * 2 + 8,
    css: `div{display:flex;gap:8px}p,h2{margin:6px 8px}h2{width:${width - 16}px}img{width:${width}px}`,
    head: `<div><h2>before (${opt.before.replace(/[<&]/g, "")})</h2><h2>after</h2></div>`,
    rows,
  });
}

const browser = await chromium.launch({ args: GPU_ARGS });
let failed = false;
let old;
try {
  if (opt.before) old = checkOut(opt.before);
  for (const style of styles) {
    const before = old && (await shoot(old, style, path.join(out, "before")));
    const after = await shoot(undefined, style, out);
    if (before) await sheet(before, after, path.join(out, `sheet-${style || "default"}${device}.png`));
    if (opt.perf) await time(old ? [{ tree: old, ms: "beforeMs" }, { ms: "afterMs" }] : [{ ms: "ms" }], style);
  }
} catch (e) {
  console.log(JSON.stringify({ error: e.message }));
  failed = true;
} finally {
  await browser.close();
  old?.remove();
}
process.exit(failed ? 1 : 0);
