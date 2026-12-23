import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { KeptChars, readKept } from "./src/profiles/keptJson.ts";`,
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
const { KeptChars, readKept } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

mem.set("bad", "{not json");
ok(JSON.stringify(readKept("bad")) === "{}", "a corrupt blob reads as empty");
ok(JSON.stringify(readKept("none")) === "{}", "a missing blob reads as empty");

mem.set("null", "null");
ok(JSON.stringify(readKept("null")) === "{}", "so does a stored null");

const chars = () => JSON.parse(mem.get("k")).chars;
const k = new KeptChars("k", { v: 1, chars: { aino: { n: 1 } } });
k.flush();
ok(!mem.has("k"), "a clean store does not write");
k.touch("aino");
k.flush();
ok(mem.get("k") === '{"v":1,"chars":{"aino":{"n":1}}}', "a touched store writes on flush");

const other = new KeptChars("k", { v: 1, chars: { aino: { n: 1 }, bertta: { n: 5 } } });
k.d.chars.aino.n = 2;
k.touch("aino");
k.flush();
other.touch("bertta");
other.flush();
ok(chars().aino.n === 2 && chars().bertta.n === 5, "a tab writes only the character it changed");
other.d.chars.aino.n = 9;
other.flush();
ok(chars().aino.n === 2, "a tab with nothing changed writes nothing");

full = true;
k.d.chars.aino.n = 3;
k.touch("aino");
let threw = false;
try {
  k.flush();
} catch {
  threw = true;
}
ok(!threw, "full storage does not throw");
full = false;
k.flush();
ok(chars().aino.n === 3, "and what it refused is written once there is room");

other.keepOnly(["bertta"]);
other.touch("bertta");
other.flush();
ok(!chars().aino && chars().bertta.n === 5, "a deleted character leaves the block");
k.d.chars.cecilia = { n: 7 };
k.touch("cecilia");
k.flush();
ok(!chars().aino && chars().cecilia.n === 7, "and a tab that still remembers it does not bring it back");

mem.delete("k");
k.d.chars.aino = { n: 4 };
k.touch("cecilia");
k.flush();
ok(chars().aino.n === 4 && chars().cecilia.n === 7, "with the storage emptied, everything the page remembers is written");
process.exit(failed ? 1 : 0);
