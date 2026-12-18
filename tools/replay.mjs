// Replays a recording made with `__levi.replay` (start(), play, stop()) against the real world and prints the first
// tick whose state hash parts from the recording. The sim runs inside the game page, so the real heights, pistes and
// collisions are used; start the game first (`npm run dev` in game/, or E2E_BASE for a built one).
//   node tools/replay.mjs recording.json
// Make a recording: in a ?debug game, `__levi.replay.start()`, play, then `copy(JSON.stringify(__levi.replay.stop()))`.
import fs from "node:fs";
import { chromium } from "../game/node_modules/playwright/index.mjs";
import { BASE, GPU_ARGS, boot } from "../game/tests/e2e/lib.mjs";

const file = process.argv[2];
if (!file) {
  console.error("usage: node tools/replay.mjs recording.json");
  process.exit(2);
}
const rec = JSON.parse(fs.readFileSync(file, "utf8"));
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await boot(page);
  const r = await page.evaluate((x) => window.__levi.replay.play(x), rec);
  if (r.ok) console.log(`replay: ${r.ticks} ticks, no divergence`);
  else console.log(`replay: parted at tick ${r.divergedAt} of ${rec.ticks} (expected hash ${r.expected}, got ${r.got})`);
  process.exitCode = r.ok ? 0 : 1;
} finally {
  await browser.close();
}
