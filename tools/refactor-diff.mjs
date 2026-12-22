#!/usr/bin/env node
// Old-vs-new equivalence check for behaviour-neutral refactors of one module.
// node tools/refactor-diff.mjs --new game/src/npc/moose.ts --scenario tools/refactor-scenarios/moose.mjs [--old REF] [--seeds 40]
// The scenario default-exports (mod, seed, THREE, shared) => string[]; an optional async export `setup` builds `shared` once (one line per tick); both versions must print the same lines.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i < 0 ? d : process.argv[i + 1];
};
const repo = resolve(dirname(new URL(import.meta.url).pathname), "..");
const game = join(repo, "game");
const newFile = resolve(arg("new"));
const scenario = resolve(arg("scenario"));
const ref = arg("old", "origin/main");
const seeds = Number(arg("seeds", "40"));
if (!newFile || !scenario) throw new Error("--new and --scenario are required");

const { installBrowserStubs } = await import(pathToFileURL(join(game, "tests/helpers/browser.mjs")));
installBrowserStubs();
const { installBeasts } = await import(pathToFileURL(join(game, "tests/helpers/beasts.mjs")));
const THREE = await import(pathToFileURL(join(game, "node_modules/three/build/three.module.js")));
const { build } = await import(pathToFileURL(join(game, "node_modules/esbuild/lib/main.js")));

const rel = newFile.slice(repo.length + 1);
const oldSrc = execFileSync("git", ["show", `${ref}:${rel}`], { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 });
const oldFile = join(dirname(newFile), `${basename(newFile, ".ts")}.__old.ts`);
const tmp = mkdtempSync(join(game, "node_modules/.refactor-diff-"));
writeFileSync(oldFile, oldSrc);
const load = async (file, name) => {
  const out = await build({
    stdin: {
      contents: `export * from ${JSON.stringify(file)}; export { BEASTS } from ${JSON.stringify(join(game, "src/npc/beast/list.ts"))}; export { installBeast } from ${JSON.stringify(join(game, "src/npc/beast/data.ts"))};`,
      resolveDir: game,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    external: ["three", "three/*"],
  });
  const f = join(tmp, `${name}.mjs`);
  writeFileSync(f, out.outputFiles[0].text);
  const mod = await import(pathToFileURL(f));
  installBeasts(mod);
  return mod;
};
let bad = 0;
try {
  const A = await load(oldFile, "old");
  const B = await load(newFile, "new");
  const sc = await import(pathToFileURL(scenario));
  const run = sc.default;
  const shared = (await sc.setup?.()) ?? null;
  const seen = new Set();
  for (let seed = 1; seed <= seeds; seed++) {
    const a = run(A, seed, THREE, shared);
    const b = run(B, seed, THREE, shared);
    for (const l of a) seen.add(l.split(",")[0]);
    const i = a.findIndex((l, k) => l !== b[k]);
    if (i >= 0 || a.length !== b.length) {
      bad++;
      console.log(`seed ${seed}: first difference at tick ${i}\n  old ${a[i]}\n  new ${b[i]}`);
    }
  }
  console.log(`${bad ? "DIFFERENT" : "SAME"}: ${seeds - bad}/${seeds} seeds identical; first fields seen: ${[...seen].join(" ")}`);
} finally {
  unlinkSync(oldFile);
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(bad ? 1 : 0);
