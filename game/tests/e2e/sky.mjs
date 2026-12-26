// Pictures of the sky over a few boxes and chimneys, drawn by the game's sky and render passes without starting the game; see the look skill.
//   node tests/e2e/sky.mjs <out dir> [--shot "h=22&activity=1&yaw=2&pitch=0.5"]... [--style painted]... [--size 640x360]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { imageTag, saveSheet, withDevPage } from "./helpers/devPage.mjs";
import { GPU_ARGS } from "./lib.mjs";
import { checkStyle } from "./look-styles.mjs";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    shot: { type: "string", multiple: true, default: [""] },
    style: { type: "string", multiple: true, default: ["painted", "kunta"] },
    size: { type: "string", default: "640x360" },
  },
});
const [out] = positionals;
if (!out) throw new Error('usage: node tests/e2e/sky.mjs <out dir> [--shot "h=22&activity=1"]... [--style painted]... [--size 640x360]');
for (const style of opt.style) checkStyle(style);
const [width, height] = opt.size.split("x").map(Number);

/** Draws every shot in one style; returns the pictures' paths. */
async function shoot(style) {
  const { answer, errors } = await withDevPage({ browser, url: `sky.html?${new URLSearchParams({ style })}`, viewport: { width, height } }, async (page) => {
    const files = [];
    for (const [i, spec] of opt.shot.entries()) {
      const png = await page.evaluate((query) => {
        window.__sky.draw(query);
        return window.__sky.png();
      }, spec);
      const file = path.join(out, `${i + 1}-${style}.png`);
      writeFileSync(file, Buffer.from(png.split(",")[1], "base64"));
      files.push(file);
    }
    return files;
  });
  if (errors.length) throw new Error(errors.join("\n"));
  return answer;
}

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  mkdirSync(out, { recursive: true });
  const columns = [];
  for (const style of opt.style) columns.push(await shoot(style));
  const rows = opt.shot.map((spec, i) => `<p>${i + 1}. ${spec.replace(/&/g, "&amp;") || "as is"}</p><div>${columns.map((c) => imageTag(c[i])).join("")}</div>`);
  await saveSheet(browser, path.join(out, "sheet.png"), {
    width: (width + 8) * opt.style.length,
    css: `div{display:flex;gap:8px}p{margin:6px 8px}img{width:${width}px}`,
    head: `<div>${opt.style.map((s) => `<p style="width:${width - 16}px">${s}</p>`).join("")}</div>`,
    rows,
  });
} catch (e) {
  console.log(JSON.stringify({ error: e.message }));
  process.exitCode = 1;
} finally {
  await browser.close();
}
