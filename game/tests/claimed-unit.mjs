import { build } from "esbuild";

const out = await build({
  entryPoints: [new URL("../src/events/done.ts", import.meta.url).pathname],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const m = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fails = 0;
const eq = (name, a, b) => {
  if (a !== b) {
    console.log(`FAIL ${name}: ${a} != ${b}`);
    fails++;
  }
};
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };
eq("empty", m.loadClaimed("k"), "");
m.saveClaimed("k", "day7");
eq("saved", m.loadClaimed("k"), "day7");
eq("other key", m.loadClaimed("j"), "");
eq("not dealt with yet", m.doneEncounters.has("day7"), false);
eq("recalled", m.recallClaimed("k"), "day7");
eq("dealt with after a reload", m.doneEncounters.has("day7"), true);
eq("nothing to recall", m.recallClaimed("j"), "");
eq("nothing is not a surprise", m.doneEncounters.size, 1);
globalThis.localStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};
eq("blocked read", m.loadClaimed("k"), "");
m.saveClaimed("k", "x");
console.log(fails ? "claimed-unit: FAILED" : "claimed-unit: ok");
process.exit(fails ? 1 : 0);
