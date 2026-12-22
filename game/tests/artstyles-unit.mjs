import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/art/styles.ts"; export * as hooks from "./src/art/hooks.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  loader: { ".css": "text" },
  write: false,
  logLevel: "silent",
});
const { ART_STYLES, loadArtStyle, pickStyle, hooks } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const styles = [
  { id: "done", name: "Done", ready: true },
  { id: "wip", name: "Unfinished", ready: false },
];
const pick = (search, saved) => pickStyle(search, saved, styles)?.id ?? null;
ok(pick("", null) === null, "no choice is today's look");
ok(pick("", "done") === "done", "a saved finished style opens");
ok(pick("", "wip") === null, "a saved unfinished style does not open by itself");
ok(pick("", "gone") === null, "a saved style that no longer exists is today's look");
ok(pick("?style=wip", null) === "wip", "the address opens an unfinished style");
ok(pick("?style=wip", "done") === "wip", "the address wins over the saved choice");
ok(pick("?style=today", "done") === null, "?style=today forces today's look");
ok(new Set(ART_STYLES.map((s) => s.id)).size === ART_STYLES.length && !ART_STYLES.some((s) => s.id === "today"), "style ids are unique and not today");

const load = async (search, change) => {
  globalThis.location = { search };
  const errors = [];
  const real = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  const before = ART_STYLES[0].load;
  ART_STYLES[0].load = change;
  try {
    await loadArtStyle();
  } finally {
    console.error = real;
    ART_STYLES[0].load = before;
  }
  return errors;
};
const page = { root: { dataset: {} }, sheets: [] };
globalThis.document = {
  documentElement: page.root,
  body: { append: (el) => page.sheets.push(el.textContent) },
  createElement: () => ({ textContent: "" }),
};
const first = `?style=${ART_STYLES[0].id}`;
{
  const errors = await load(first, () => Promise.reject(new Error("offline")));
  ok(errors.length === 1 && errors[0].includes("offline"), "a style that fails to load is logged");
  ok(!page.sheets.length && page.root.dataset.art === undefined, "a style that fails to load leaves the menus alone");
  let set = 0;
  await load(first, async () => ({
    default: { css: "a{}", setup: () => set++, shaders: { snow: (s) => `${s}!` }, values: { shadow: (v) => ({ ...v, size: 7 }) } },
  }));
  ok(set === 1, "setup runs once");
  ok(page.sheets.join() === "a{}" && page.root.dataset.art === ART_STYLES[0].id, "a style's sheet is added and the page is marked with its id");
  ok(hooks.artShader("snow", "a") === "a!", "a shader hook changes today's text");
  ok(hooks.artShader("snowGlow", "a") === "a", "a shader without a hook stays as it is");
  ok(hooks.artValue("shadow", { size: 1, bias: 2, normalBias: 3, radius: 4 }).size === 7, "a value hook changes today's value");
  ok(hooks.artModel("tree") === undefined && hooks.artScreen() === null && hooks.artOnFrame() === undefined, "hooks the style leaves out are empty");
  const late = await load(first, async () => ({ default: { css: "b{}" } }));
  ok(late.length === 1 && late[0].includes("before the art style was ready"), "a style put in place too late is refused");
  ok(page.sheets.length === 1, "a refused style adds no sheet");
}

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src");
const IMPORT = /^\s*(?:import|export)(?!\s+type\b)\s*(?:([^;'"]*?)\sfrom\s*)?["'](\.[^"']+)["']/gm;
const typesOnly = (names) =>
  /^\{[^}]*\}$/.test(names ?? "") &&
  names
    .slice(1, -1)
    .split(",")
    .every((n) => !n.trim() || n.trim().startsWith("type "));
const imports = (file) => {
  const out = [];
  for (const [, names, spec] of fs.readFileSync(file, "utf8").matchAll(IMPORT)) {
    if (typesOnly(names)) continue;
    const base = path.resolve(path.dirname(file), spec);
    const hit = [`${base}.ts`, path.join(base, "index.ts"), base].find((f) => f.endsWith(".ts") && fs.existsSync(f));
    if (hit) out.push(hit);
  }
  return out;
};
const reach = (entry) => {
  const from = new Map([[entry, null]]);
  for (const f of from.keys()) for (const t of imports(f)) if (!from.has(t)) from.set(t, f);
  return from;
};
const rel = (f) => path.relative(src, f);
const hooksFile = path.join(src, "art/hooks.ts");
for (const { id } of ART_STYLES) {
  const from = reach(path.join(src, "art", id, "index.ts"));
  const trail = [];
  for (let f = from.has(hooksFile) ? hooksFile : null; f; f = from.get(f)) trail.unshift(rel(f));
  ok(!trail.length, `the ${id} style must not reach art/hooks: ${trail.join(" > ")}`);
}
const game = reach(path.join(src, "main.ts"));
ok(game.size > 300 && game.has(hooksFile), `the import walk covers the game (${game.size} files)`);
const all = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith(".ts"));
for (const f of all) {
  if (f.startsWith(`art${path.sep}`)) continue;
  for (const t of imports(path.join(src, f))) {
    const r = rel(t).split(path.sep);
    ok(r[0] !== "art" || r.length === 2, `${f} imports ${rel(t)}: only art/styles.ts may load a style`);
  }
}

if (bad) process.exit(1);
console.log("art styles: ok");
