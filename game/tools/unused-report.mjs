// Report-only: prints what is new since tests/unused-baseline.txt; shrink it with --update when you delete code.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = path.join(root, "tests", "unused-baseline.txt");
const r = spawnSync("npx", ["knip", "--no-exit-code", "--reporter", "json"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
let report;
try {
  report = JSON.parse(r.stdout);
} catch {
  console.log(`unused-report: knip gave no report (${(r.stderr || "").trim().split("\n").pop() || "no output"}); skipped`);
  process.exit(0);
}
// Knip misses two kinds of use: the bundles unit tests write as a string, and the content of a place, which is outside this folder.
const read = (dir, ext) =>
  fs
    .readdirSync(path.join(root, dir), { recursive: true })
    .filter((f) => f.endsWith(ext))
    .map((f) => fs.readFileSync(path.join(root, dir, f), "utf8"))
    .join("\n");
const elsewhere = `${read("tests", ".mjs")}\n${read("../places", ".ts")}`;
const usedElsewhere = (name) => new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`).test(elsewhere);
const found = new Set();
for (const i of report.issues) {
  if (i.files?.length && !elsewhere.includes(i.file.replace(/\.ts$/, ""))) found.add(`${i.file} (unused file)`);
  for (const kind of ["dependencies", "devDependencies", "unlisted", "unresolved"]) {
    for (const d of i[kind] ?? []) found.add(`${i.file} ${kind}: ${d.name}`);
  }
  for (const kind of ["exports", "types", "enumMembers", "duplicates"]) {
    for (const e of i[kind] ?? []) if (!e.name || !usedElsewhere(e.name)) found.add(`${i.file} ${kind}: ${e.name ?? JSON.stringify(e)}`);
  }
}
const lines = [...found].sort();
if (process.argv.includes("--update")) {
  fs.writeFileSync(BASELINE, `${lines.join("\n")}\n`);
  console.log(`unused-report: baseline now lists ${lines.length}`);
  process.exit(0);
}
const known = new Set(fs.existsSync(BASELINE) ? fs.readFileSync(BASELINE, "utf8").split("\n") : []);
const fresh = lines.filter((l) => !known.has(l));
const gone = [...known].filter((l) => l && !found.has(l)).length;
console.log(`unused-report (report only): ${lines.length} unused, ${fresh.length} new since the baseline, ${gone} fixed since.`);
for (const l of fresh) console.log(`  new: ${l}`);
if (fresh.length) console.log("  Drop a needless `export`, delete the code, or refresh with: node tools/unused-report.mjs --update");
