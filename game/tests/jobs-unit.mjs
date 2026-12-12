// Node unit checks for delivery runs (src/jobs/rules.ts): every board stands at a real venue and has runs to give,
// a run goes to another venue in range and never to the same door twice in a row, the pay grows with the distance,
// on time pays a tip that shrinks with the clock, late pays less, and a steady hour of runs is worth a good part of a
// cabin without buying one in minutes.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/jobs/rules.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const J = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const venues = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8")).venues;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (const b of J.JOB_BOARDS) {
  const from = venues.find((v) => v.id === b.venue);
  ok(!!from, `the ${b.what} board stands at venue ${b.venue}`);
  if (!from) continue;
  const seen = new Set();
  let inRange = true;
  let notSelf = true;
  for (let i = 0; i < 40; i++) {
    const r = J.pickRun(from, venues, i / 40);
    if (!r) {
      inRange = false;
      break;
    }
    seen.add(r.to);
    if (r.to === from.id) notSelf = false;
    if (r.dist < J.MIN_RUN_M || r.dist > J.MAX_RUN_M) inRange = false;
  }
  ok(inRange && notSelf, `${b.what}: every run goes to another venue ${J.MIN_RUN_M}-${J.MAX_RUN_M} m away`);
  ok(seen.size >= 5, `${b.what}: runs go to ${seen.size} different places (at least 5)`);
  const first = J.pickRun(from, venues, 0.5);
  let repeat = false;
  for (let i = 0; i < 40; i++) if (J.pickRun(from, venues, i / 40, first.to)?.to === first.to) repeat = true;
  ok(!repeat, `${b.what}: the next run never goes straight back to the last door`);
}

ok(
  J.pickRun({ id: "x", name: "x", kind: "hotel", door: [0, 0] }, [{ id: "y", name: "y", kind: "hotel", door: [50, 0] }], 0.5) === null,
  "no venue in range: no run",
);
ok(J.runPay(1500) > J.runPay(500) && J.runLimit(1500) > J.runLimit(500), "a longer run pays more and allows more time");

const run = (dist, t) => ({ board: "v17", to: "v1", toName: "Somewhere", x: 0, z: 0, dist, pay: J.runPay(dist), limit: J.runLimit(dist), t });
{
  const fast = J.settle(run(600, 10));
  const slow = J.settle(run(600, J.runLimit(600) - 5));
  const late = J.settle(run(600, J.runLimit(600) + 1));
  ok(!fast.late && fast.tip > slow.tip && slow.tip >= 0, "on time: a quicker hand-over earns a bigger tip");
  ok(late.late && late.tip === 0 && late.paid < fast.paid, "late: no tip and less pay");
  ok(J.timeLeft(run(600, J.runLimit(600) + 1)) === "late" && /^\d+:\d\d$/.test(J.timeLeft(run(600, 0))), "the clock reads m:ss, then late");
}

{
  // a steady hour on foot: jog at 5 m/s to the door, then the same distance back to a board, on typical 600 m runs
  const dist = 600;
  const there = dist / 5;
  const r = J.settle(run(dist, there));
  const perHour = (3600 / (there * 2 + 15)) * (r.paid + r.tip);
  ok(perHour > 600 && perHour < 1500, `an hour of runs on foot earns about €${Math.round(perHour)} (€600-1500: a cabin in an evening, not minutes)`);
}

if (bad) {
  console.error(`${bad} jobs check(s) failed`);
  process.exit(1);
}
console.log("jobs: all checks passed");
