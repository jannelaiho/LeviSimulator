// Node unit checks for the airport errands: the bag call and collection, and the tourist's run.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/airporterrands/rules.ts"; export { newAirport, callBack, collect, report, beltStops } from "./src/airport/model.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const a = M.newAirport(7);
ok(!M.callBack(a) && !a.called, "the airport does not ring about a bag still on its way");
ok(!M.collect(a), "nothing to collect while the bag is waiting");
M.beltStops(a);
ok(!M.collect(a), "a lost bag cannot be collected before the desk has rung");
ok(M.callBack(a) && a.called, "a lost bag gets the call");
ok(M.collect(a) && a.bag === "found", "after the call the bag is collected");
ok(!M.collect(a), "a bag is collected once");
const b = M.newAirport(9);
M.beltStops(b);
M.report(b);
ok(M.callBack(b) && M.collect(b), "a reported bag turns up and is collected too");

ok(M.runLimit(0) === M.SLACK_S, "no distance still leaves the slack");
ok(M.runLimit(350) === Math.round(M.SLACK_S + 350 / M.JOG_MPS), "the time to run grows with the distance");
ok(M.runLimit(-5) === M.SLACK_S, "a negative distance counts as none");
ok(M.tip(30, 30) === M.FLIGHT_TIP, "arriving at once earns the whole tip");
ok(M.tip(0, 30) === 0 && M.tip(-3, 30) === 0, "arriving at the last second earns no tip");
ok(M.tip(15, 30) > 0 && M.tip(15, 30) < M.FLIGHT_TIP, "half the time left earns part of the tip");
ok(M.tip(5, 0) === 0, "a zero limit cannot divide");
ok(M.tip(10, 30) % 5 === 0, "the tip is in whole fives");
for (const k of ["call", "collect", "start", "win", "late", "hurry"]) {
  const t = typeof M.LINES[k] === "function" ? M.LINES[k](40) : M.LINES[k];
  ok(!/\b(press|tap|click)\b/i.test(t) && !/\[?\b[EQC]\b\]?/.test(t.replace(/\bE\b(?=\s*$)/, "")), `the ${k} line names no keys`);
}

process.exit(bad ? 1 : 0);
