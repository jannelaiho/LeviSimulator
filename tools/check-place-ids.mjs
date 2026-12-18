import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const roots = ["game/src", "game/worker"];
const skip = ["game/src/place/", "game/worker/worker-configuration.d.ts"];
const rules = [
  [/\b(?:lift|piste|road|way|node|relation)\d{5,}\b/, "feature id"],
  [/["'`]b\d{6,}["'`]/, "building id"],
  [/["'`]r\d{6,}["'`]/, "road id"],
  [/["'`]v\d{1,3}["'`]/, "venue id"],
  [/(?<![\d.])-1450(?![\d.])/, "village core x"],
];

const allowFile = path.join(root, "tools/place-ids-allow.txt");
const allow = fs
  .readFileSync(allowFile, "utf8")
  .split("\n")
  .filter((l) => l.trim() && !l.startsWith("#"))
  .map((l) => {
    const [file, text] = l.split("\t");
    return { file, text };
  });
const used = new Set();

const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name !== "node_modules") walk(rel);
    } else if (/\.ts$/.test(e.name) && !skip.some((s) => rel.startsWith(s))) files.push(rel);
  }
};
for (const r of roots) walk(r);

const found = [];
for (const file of files) {
  fs.readFileSync(path.join(root, file), "utf8")
    .split("\n")
    .forEach((line, i) => {
      for (const [re, what] of rules) {
        const m = line.match(re);
        if (!m) continue;
        const idx = allow.findIndex((a) => a.file === file && line.includes(a.text));
        if (idx >= 0) used.add(idx);
        else found.push(`${file}:${i + 1}: ${what} ${m[0]}`);
      }
    });
}
const stale = allow.filter((_, i) => !used.has(i));

if (found.length || stale.length) {
  for (const f of found) console.error(f);
  for (const s of stale) console.error(`tools/place-ids-allow.txt: stale entry ${s.file}\t${s.text}`);
  console.error(
    "check-place-ids: Levi ids belong in places/levi (anchors, venue tags); read them through place/anchors.ts or place/venues.ts. " +
      "Something that must stay goes in tools/place-ids-allow.txt as <file><TAB><text on the line>.",
  );
  process.exit(1);
}
console.log(`check-place-ids: ${files.length} files clean`);
