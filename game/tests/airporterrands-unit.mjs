import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/airporterrands/rules.ts"; export { newAirport, callBack, collect, report, beltStops, leave, ridesFor, RIDES, BACK } from "./src/airport/model.ts";`,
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

const back = (st) => M.ridesFor(st, [...M.RIDES, { id: "helicopter", label: "", price: 500, caption: "", silent: true }]).map((r) => r.id);
const trip = M.newAirport(11);
ok(back(trip).join() === "bus,taxi,helicopter" && back(undefined).join() === "bus,taxi,helicopter", "the first trip out is paid as before");
M.leave(trip, "bus");
ok(back(trip).join() === "back,helicopter" && M.BACK.price === 0 && M.BACK.silent, "a later visit gets a free, silent lift back");
ok(back({ ...M.newAirport(12), bag: "found" })[0] === "back", "a flight run without an airport trip gets the free lift too");

ok(M.settling(5, false, 1) === M.SETTLE_S, "the airport does not ring while the player is still there or on the road");
ok(M.settling(5, true, 1) === 4 && M.settling(0.5, true, 1) === 0, "it rings once the player has been in the village a while");

process.exit(bad ? 1 : 0);
