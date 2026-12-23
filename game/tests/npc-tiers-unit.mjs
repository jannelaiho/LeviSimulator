import { build } from "./helpers/build.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-npctiers-"));
const outfile = join(dir, "bundle.mjs");
const gameDir = fileURLToPath(new URL("../", import.meta.url));
try {
  await build({
    stdin: { contents: `export { tierDt, STEP_NEAR, STEP_FAR_AT } from "./src/npc/common.ts";`, resolveDir: gameDir, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    write: true,
  });
  const { tierDt, STEP_NEAR, STEP_FAR_AT } = await import(pathToFileURL(outfile));
  const dt = 1 / 60;
  const run = (dist, farDt, seconds) => {
    const b = { stepAcc: 0 };
    let steps = 0;
    let advanced = 0;
    for (let i = 0; i < seconds * 60; i++) {
      const d = tierDt(b, dist, dt, farDt);
      if (d > 0) steps++;
      advanced += d;
    }
    return { steps, advanced, left: b.stepAcc };
  };
  const near = run(STEP_NEAR - 1, 0.2, 10);
  assert.equal(near.steps, 600);
  const mid = run(STEP_NEAR + 1, 0.2, 10);
  assert.ok(mid.steps >= 190 && mid.steps <= 201, `mid steps ${mid.steps}`);
  const far = run(STEP_FAR_AT + 1, 0.2, 10);
  assert.ok(far.steps >= 44 && far.steps <= 51, `far steps ${far.steps}`);
  for (const r of [near, mid, far]) assert.ok(Math.abs(r.advanced + r.left - 10) < 1e-6, "no simulated time is lost");
  const b = { stepAcc: 0.15 };
  tierDt(b, STEP_NEAR - 1, dt, 0.2);
  assert.equal(b.stepAcc, 0, "coming close drops the banked time");
  console.log("ALL OK");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
