// Fails when src gains a runtime import cycle. Type-only imports and import() are ignored: they are erased or
// lazy, so they cannot reorder module loading. Cycles are reported as strongly connected groups of modules.
// tests/cycles-allowed.txt lists today's groups (one per line, members sorted); it may only shrink, so delete a
// line when you break its cycle.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith(".ts") && !p.endsWith(".d.ts")) files.push(p);
  }
};
walk(src);
const known = new Set(files);
const resolve = (from, spec) => {
  if (!spec.startsWith(".")) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const c of [`${base}.ts`, path.join(base, "index.ts"), base]) if (known.has(c)) return c;
  return null;
};
// "import x from", "import {a} from", "import 'x'", "export * from", "export {a} from"; not "import type" / "export type"
const RE = /^\s*(?:import|export)(?!\s+type\b)\s*(?:[^;'"]*?\sfrom\s*)?["']([^"']+)["']/gm;
const edges = new Map();
for (const f of files) {
  const text = fs
    .readFileSync(f, "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const out = new Set();
  for (const m of text.matchAll(RE)) {
    const t = resolve(f, m[1]);
    if (t && t !== f) out.add(t);
  }
  edges.set(f, [...out]);
}
// Tarjan strongly connected components
let idx = 0;
const st = [];
const meta = new Map();
const groups = [];
const visit = (v) => {
  const m = { i: idx, low: idx, on: true };
  idx++;
  meta.set(v, m);
  st.push(v);
  for (const w of edges.get(v)) {
    if (!meta.has(w)) {
      visit(w);
      m.low = Math.min(m.low, meta.get(w).low);
    } else if (meta.get(w).on) m.low = Math.min(m.low, meta.get(w).i);
  }
  if (m.low === m.i) {
    const g = [];
    let w;
    do {
      w = st.pop();
      meta.get(w).on = false;
      g.push(path.relative(src, w));
    } while (w !== v);
    if (g.length > 1) groups.push(g.sort().join(" "));
  }
};
for (const f of files) if (!meta.has(f)) visit(f);

const listFile = path.join(root, "tests", "cycles-allowed.txt");
if (process.argv.includes("--write")) {
  fs.writeFileSync(listFile, `${groups.sort().join("\n")}\n`);
  process.exit(0);
}
const allowed = new Set(fs.readFileSync(listFile, "utf8").split("\n").filter(Boolean));
const added = groups.filter((g) => !allowed.has(g));
const gone = [...allowed].filter((g) => !groups.includes(g));
if (added.length || gone.length) {
  for (const g of added) console.log(`FAIL new import cycle among: ${g}`);
  for (const g of gone) console.log(`FAIL cycle group changed or fixed, update tests/cycles-allowed.txt (node tests/cycles-unit.mjs --write): ${g}`);
  process.exit(1);
}
console.log(`ok ${groups.length} known import cycle groups, none new`);
