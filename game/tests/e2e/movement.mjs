// Film strips of how the player's body moves, by the game's own steps and avatar on made-up ground, without starting the game; see the look skill.
//   node tests/e2e/movement.mjs <out dir> [--case walk --case "up@deg=30&every=3"]... [--style kunta]... [--flags a,b]
//                               [--before <commit>]: the same strips from that commit too, above them in sheet-<style>.jpg
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { checkOut, imageTag, saveSheet, withDevPage } from "./helpers/devPage.mjs";
import { GPU_ARGS } from "./lib.mjs";
import { checkStyle } from "./look-styles.mjs";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    case: { type: "string", multiple: true },
    style: { type: "string", multiple: true, default: ["painted", "kunta"] },
    before: { type: "string" },
    flags: { type: "string", default: "" },
  },
});
const [out] = positionals;
if (!out) throw new Error('usage: node tests/e2e/movement.mjs <out dir> [--case "up@deg=30&every=3"]... [--style kunta]... [--flags a,b] [--before <commit>]');
for (const style of opt.style) checkStyle(style);

const PAGE_FILES = ["movement.html", "src/debug/movement.ts"];
/** Game code the page needs that commits before it do not have. */
const NEWER_FILES = ["src/player/trickTurn.ts", "src/npc/skiFeet.ts"];
const CELL = { width: 220, height: 290 };

async function shoot(tree, style, dir) {
  const query = new URLSearchParams({ wait: "1", style, ...(opt.flags && { flags: opt.flags }) });
  const { answer, errors } = await withDevPage({ browser, ...tree, url: `movement.html?${query}`, viewport: CELL }, async (page) => {
    const strips = [];
    mkdirSync(dir, { recursive: true });
    const specs = opt.case ?? (await page.evaluate(() => window.__movement.cases));
    for (const [i, spec] of specs.entries()) {
      const at = spec.indexOf("@");
      const name = at < 0 ? spec : spec.slice(0, at);
      const { jpg, ...info } = await page.evaluate((q) => window.__movement.film(q), `case=${name}${at < 0 ? "" : `&${spec.slice(at + 1)}`}`);
      const strip = path.join(dir, `${i + 1}-${name}-${style}.jpg`);
      writeFileSync(strip, Buffer.from(jpg.split(",")[1], "base64"));
      strips.push({ strip, spec, wide: info.speeds.length });
      console.log(JSON.stringify({ strip, ...info }));
    }
    return strips;
  });
  if (errors.length) {
    console.log(JSON.stringify({ errors }));
    failed = true;
  }
  return answer;
}

const plain = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const browser = await chromium.launch({ args: GPU_ARGS });
let failed = false;
let old;
try {
  if (opt.before) old = checkOut(opt.before, PAGE_FILES, NEWER_FILES);
  for (const style of opt.style) {
    const before = old && (await shoot(old, style, path.join(out, "before")));
    const after = await shoot(undefined, style, out);
    const rows = after.map(({ strip, spec }, i) =>
      before
        ? `<p>${plain(spec)}: before (${plain(opt.before)}), then after</p>${imageTag(before[i].strip)}${imageTag(strip)}`
        : `<p>${plain(spec)}</p>${imageTag(strip)}`,
    );
    await saveSheet(browser, path.join(out, `sheet-${style}.jpg`), {
      width: CELL.width * Math.max(...after.map((s) => s.wide)),
      css: "p{margin:8px}img{display:block;margin-bottom:4px}",
      rows,
    });
  }
} catch (e) {
  console.log(JSON.stringify({ error: e.message }));
  failed = true;
} finally {
  await browser.close();
  old?.remove();
}
process.exit(failed ? 1 : 0);
