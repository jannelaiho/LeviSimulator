// Node unit checks for the per-character store wrapper shared by achievements and scores: lazy flush, force flush,
// blocked storage and a corrupt blob.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { KeptJson, readKept } from "./src/profiles/keptJson.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});

const mem = new Map();
let full = false;
globalThis.localStorage = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => {
    if (full) throw new Error("quota");
    mem.set(k, v);
  },
};
globalThis.addEventListener = () => {};
const { KeptJson, readKept } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

mem.set("bad", "{not json");
ok(JSON.stringify(readKept("bad")) === "{}", "a corrupt blob reads as empty");
ok(JSON.stringify(readKept("none")) === "{}", "a missing blob reads as empty");

const d = { n: 1 };
const k = new KeptJson("k", d);
k.flush();
ok(!mem.has("k"), "a clean store does not write");
k.flush(true);
ok(mem.get("k") === '{"n":1}', "a forced flush writes");
d.n = 2;
k.flush();
ok(mem.get("k") === '{"n":1}', "an unchanged-flag store keeps the old blob");
k.touch();
k.flush();
ok(mem.get("k") === '{"n":2}', "a touched store writes on flush");
full = true;
d.n = 3;
k.touch();
let threw = false;
try {
  k.flush();
} catch {
  threw = true;
}
ok(!threw, "full storage does not throw");
process.exit(failed ? 1 : 0);
