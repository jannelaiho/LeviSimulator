import { build } from "./helpers/build.mjs";

const out = await build({ entryPoints: [new URL("../src/interiors/keepTrying.ts", import.meta.url).pathname], bundle: true, write: false, format: "esm" });
const { keepTrying } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const settle = () => new Promise((r) => setImmediate(r));
const waits = [];
globalThis.setTimeout = (fn, ms) => waits.push({ fn, ms });

let network = false;
let tries = 0;
const start = keepTrying(() => (tries++, network ? Promise.resolve() : Promise.reject(new Error("offline"))), 10_000);
ok(tries === 0, "nothing is fetched before the start");
for (let frame = 0; frame < 100; frame++) start();
await settle();
ok(tries === 1, "asking on every frame fetches once");
ok(waits.length === 1 && waits[0].ms === 10_000, "a failed fetch waits before the next");
waits.pop().fn();
await settle();
ok(tries === 2 && waits.length === 1, "and goes on trying");
network = true;
waits.pop().fn();
await settle();
start();
await settle();
ok(tries === 3 && waits.length === 0, "until it works, then stops");
process.exit(bad ? 1 : 0);
