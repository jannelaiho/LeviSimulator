// Node unit checks: the show's bursts depend only on the shared world minute.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { firePlan } from "./src/events/firePlan.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

let same = true;
for (let i = 0; i < 500; i++) same &&= JSON.stringify(m.firePlan(1000 + i)) === JSON.stringify(m.firePlan(1000 + i + 0.7));
check(same, "everyone in the same world minute gets the same burst");
let quiet = 0,
  triple = 0,
  lagOk = true;
for (let i = 0; i < 2000; i++) {
  const p = m.firePlan(i);
  if (!p) quiet++;
  else {
    if (p.k === 3) triple++;
    lagOk &&= p.lag >= 0 && p.lag <= 0.5 && p.k >= 1 && p.k <= 3;
  }
}
check(quiet > 300 && quiet < 500, "about a fifth of the minutes are quiet");
check(triple > 200 && triple < 600 && lagOk, "some bursts are triples and every lag is in range");
check(new Set(Array.from({ length: 50 }, (_, i) => m.firePlan(i)?.seed)).size > 30, "different minutes seed different shells");
if (failures) process.exit(1);
