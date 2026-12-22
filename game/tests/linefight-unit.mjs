import { build } from "esbuild";

const out = await build({
  stdin: {
    contents:
      'export * from "../places/levi/content/minigames/lineFight.ts"; export { FISH } from "./src/sim/minigames.ts"; export { GIANT_KG } from "./src/pikefrenzy/rules.ts";',
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const seeded = (n) => () => {
  n = (n * 16807) % 2147483647;
  return n / 2147483647;
};
const DT = 1 / 40;
const REACT_S = 0.2;

/** an angler who holds until the bar turns amber, lets go until it is low, and reacts late to both */
function angler(kg, depth, seed) {
  const rnd = seeded(seed);
  const f = m.newFight(depth, rnd);
  let hold = false;
  let want = false;
  let at = 0;
  for (let t = 0; t < 180; t += DT) {
    const w = f.tension < (hold ? 60 : 28);
    if (w !== want) {
      want = w;
      at = t + REACT_S;
    }
    if (t >= at) hold = want;
    const end = m.stepFight(f, kg, depth, hold, DT, rnd);
    if (end) return { end, t };
  }
  return { end: "never", t: 180 };
}
const tries = (kg) => Array.from({ length: 60 }, (_, i) => angler(kg, 3.5 + (i % 12) / 2, 1000 + i * 77));
const landed = (r) => r.filter((x) => x.end === "landed");
const median = (r) => r.map((x) => x.t).sort((a, b) => a - b)[r.length >> 1];

const giants = m.GIANT_KG.map(tries);
check(
  giants.every((r) => landed(r).length > 50),
  `a steady angler lands the giant pike (${giants.map((r) => landed(r).length)} of 60)`,
);
check(
  giants.every((r) => median(r) > 25 && median(r) < 80),
  `and it is a long fight (${giants.map((r) => median(r).toFixed(0))} s)`,
);
for (const [sp, d] of Object.entries(m.FISH)) check(landed(tries(d.max)).length > 50, `the biggest ${sp} (${d.max} kg) can be landed`);
check(median(tries(0.3)) < 20 && median(tries(0.3)) < median(giants[0]) / 2, "a small perch comes up quickly");

const straight = (hold) => {
  const rnd = seeded(5);
  const f = m.newFight(6, rnd);
  for (let t = 0; t < 60; t += DT) {
    const end = m.stepFight(f, m.GIANT_KG[0], 6, hold, DT, rnd);
    if (end) return end;
  }
  return "never";
};
check(straight(true) === "snapped", "only holding breaks the line");
check(straight(false) === "slack", "only letting go loses the fish");

process.exit(failures ? 1 : 0);
