import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const short = path.join(here, "helpers/shortStacks.mjs");

const reaches = (file, seen = new Set()) => {
  if (file === short) return true;
  if (seen.has(file) || !existsSync(file)) return false;
  seen.add(file);
  const names = [...readFileSync(file, "utf8").matchAll(/^(?:import|\} from) ?[^\n]*?"(\.[^"\n]+\.mjs)";/gm)].map((m) => m[1]);
  return names.some((name) => reaches(path.resolve(path.dirname(file), name), seen));
};
const scripts = readdirSync(here, { recursive: true }).filter((f) => /^(?:helpers\/)?(?!zz-)[^/]+\.mjs$/.test(f) && f !== path.basename(import.meta.url));
const bare = scripts.filter((f) => readFileSync(path.join(here, f), "utf8").includes("data:text/javascript") && !reaches(path.join(here, f)));
assert.deepEqual(bare, [], "these take build from esbuild; take it from ./helpers/build.mjs, or a crash prints the whole bundle");

const dir = mkdtempSync(path.join(tmpdir(), "shortstacks-"));
try {
  const crash = path.join(dir, "crash.mjs");
  const run = (body) => {
    writeFileSync(
      crash,
      `import ${JSON.stringify(pathToFileURL(path.join(here, "helpers/build.mjs")).href)};
const code = "export const fall = () => { throw new Error('it fell'); };//" + "x".repeat(1_000_000);
const m = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
${body}`,
    );
    const { status, stdout, stderr } = spawnSync(process.execPath, [crash], { encoding: "utf8", maxBuffer: 1 << 28 });
    return { status, out: stdout + stderr };
  };
  for (const body of [
    "m.fall();",
    "Promise.resolve().then(m.fall);",
    "setTimeout(m.fall);",
    "try { m.fall(); } catch (e) { console.error(e); process.exit(1); }",
  ]) {
    const { status, out } = run(body);
    assert.equal(status, 1, body);
    assert.ok(out.includes("it fell") && out.length < 5000, `${body} prints a readable stack, not ${out.length} characters`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("shortstacks-unit: ok");
