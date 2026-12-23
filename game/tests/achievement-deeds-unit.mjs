import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import fs from "node:fs";

const out = await build({
  stdin: {
    contents: `export { AchEngine, freshChar } from "./src/achievements/engine.ts"; export { ACHIEVEMENTS } from "./src/achievements/catalogue.ts"; export { deed } from "./src/sim/deeds.ts"; export { newState, serialize, deserialize } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
installStorageStub();
const src = new URL("../src/", import.meta.url);
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { AchEngine, freshChar, ACHIEVEMENTS, deed, newState, serialize, deserialize } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const env = { t: { lifts: 1, venues: 1 }, pistes: new Map(), venues: new Set(), summit: null, coop: new Set(), aurora: 0, remotes: 0 };
const play = (e, s) => {
  e.observe(s, 0.25, env);
  return e.evaluate().map((g) => `${g.def.id}:${g.tier}`);
};

const counted = [src, new URL("../../places/levi/", import.meta.url)]
  .flatMap((dir) => fs.readdirSync(dir, { recursive: true }).map((f) => new URL(f, dir)))
  .filter((f) => f.pathname.endsWith(".ts"))
  .flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(/\bdeed\([^\n]*?, "(\w+)"\)/g)].map((m) => m[1]));
const listed = ACHIEVEMENTS.filter((d) => d.m.startsWith("deed:"));
ok(counted.length >= 20, "the deed calls are found in the sources");
for (const k of counted)
  ok(
    listed.some((d) => d.m === `deed:${k}`),
    `the deed ${k} has an achievement`,
  );

for (const d of listed) {
  const k = d.m.slice("deed:".length);
  ok(counted.includes(k), `${d.id} waits for a deed that some code counts`);
  const s = newState(0, 0, 1);
  const e = new AchEngine(freshChar(), env.t);
  ok(!play(e, s).includes(`${d.id}:0`), `${d.id} is not given for nothing`);
  deed(s, k);
  ok(play(e, s).includes(`${d.id}:0`), `${d.id} is earned by the deed ${k}`);
}

const s = newState(0, 0, 1);
const c = freshChar();
const e = new AchEngine(c, env.t);
play(e, s);
e.unsaved = false;
for (let i = 0; i < 4; i++) deed(s, "delivery");
play(e, s);
ok(e.unsaved, "a count below the next tier still asks to be saved");
ok(c.m["deed:delivery"] === 4, "every delivery is counted");

const loaded = deserialize(serialize(s));
const again = new AchEngine(JSON.parse(JSON.stringify(c)), env.t);
play(again, loaded);
ok(again.val("deed:delivery") === 4, "a reload does not count the same deliveries twice");
deed(loaded, "delivery");
play(again, loaded);
ok(again.val("deed:delivery") === 5, "deliveries after a reload add to the earlier ones");

const owner = newState(0, 0, 1);
owner.cabins = { v: 1, owned: ["x"], decor: [], away: [] };
const home = new AchEngine(freshChar(), env.t);
ok(play(home, owner).includes("cabin:0"), "a cabin already owned earns the cabin achievement");
ok(home.val("cabins") === 1 && !play(home, owner).includes("cabin:0"), "and only once");

const fisher = newState(0, 0, 1);
const net = new AchEngine(freshChar(), env.t);
ok(!play(net, fisher).some((g) => g.startsWith("net:") || g.startsWith("ring:")), "no net achievements without a net");
fisher.fishnet = { v: 1, set: null, left: null, last: null, pulls: 40, lifted: 5, dry: 0, finds: ["photo"] };
const got = play(net, fisher);
ok(got.includes("net:0") && got.includes("net:1") && !got.includes("net:2"), "nets lifted before the achievement still count");
ok(got.includes("ring:0"), "so does a ring already given back");
ok(!play(net, fisher).some((g) => g.startsWith("net:") || g.startsWith("ring:")), "and only once");

const nextTrip = newState(0, 0, 1);
nextTrip.fishnet = { ...fisher.fishnet, lifted: 10 };
ok(play(net, nextTrip).includes("net:2"), "nets add up over trips");

process.exit(bad ? 1 : 0);
