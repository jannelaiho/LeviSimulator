import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [new URL("../src/events/shownFor.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { byKicker, ShownFor, RESULT_SHOWN_S } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const AFTER = RESULT_SHOWN_S + 0.1;
const jump = () => new ShownFor(30, 60);

let p = jump();
ok(!p.shows(100, null, 10), "nothing is shown before there is a result");
ok(p.shows(101, "a:1", 10), "a new result is shown");
ok(p.shows(101 + RESULT_SHOWN_S - 0.1, "a:1", 10), "it stays for the whole time");
ok(!p.shows(101 + AFTER, "a:1", 10), "it goes away although the player stands at the landing");
ok(!p.shows(200, "a:1", 40), "a few steps away and back do not bring it back");
ok(!p.shows(201, "a:1", 10), "it stays away while the player is about");
p.shows(210, "a:1", 90);
ok(!p.shows(211, "a:1", 45), "it is not back until the player is close");
ok(p.shows(212, "a:1", 20), "coming back to the judges shows it again");
ok(!p.shows(212 + AFTER, "a:1", 20), "and it goes away again");
ok(p.shows(230, "a:2", 20), "the next jump's result is shown");

p = jump();
p.shows(0, "a:1", 10);
ok(!p.shows(AFTER, "a:1", Infinity), "it does not follow the player away");
p.shows(20, null, 10);
ok(p.shows(21, "a:1", 10), "the same number of jumps counts as new after another run-up");

p = jump();
ok(p.shows(0, "a:1", 500) && !p.shows(AFTER, "a:1", 500), "a result far from the judges is shown once");

const kicker = { lip: [1000, -500] };
const at = (mode, dx = 20, interior = null) => byKicker({ interior, player: { mode, x: 1000 + dx, z: -500 } }, kicker);
ok(at("ski") && at("walk") && at("crashed"), "the panel belongs to a skier, a walker and a fallen player at the kicker");
ok(!at("drive") && !at("lift"), "it is not shown in a vehicle or on a lift");
ok(!at("inside", 20, { id: "v12" }) && !at("walk", 20, { id: "v12" }), "it is not shown indoors");
ok(at("ski", 249) && !at("ski", 251), "it is not shown more than 250 m away");

if (bad) process.exit(1);
