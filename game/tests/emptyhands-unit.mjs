import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/player/emptyHands.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { FISTS_UP_S, inFight, emptyHandsSlot } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const LONG_AGO = 1e9;
ok(!inFight(LONG_AGO, false, 0, false), "nothing going on: no fight");
ok(inFight(FISTS_UP_S - 0.1, false, 0, false), "a blow a moment ago: a fight");
ok(!inFight(FISTS_UP_S, false, 0, false), "the fight is over some seconds after the last blow");
ok(inFight(LONG_AGO, true, 0, false), "a raised guard before the first blow: a fight");
ok(inFight(LONG_AGO, false, 1, false), "somebody angry: a fight");
ok(inFight(LONG_AGO, false, 0, true), "a bar fight: a fight");

const street = { touch: true, busy: false, outdoors: true, roomAllows: false };
let punches = 0;
const slot = (at) => emptyHandsSlot({ ...street, ...at }, () => punches++);
ok(slot({}).label === "Punch" && !slot({}).disabled, "by touch outdoors the wheel offers a punch");
slot({}).run();
ok(punches === 1, "choosing it punches");
ok(slot({ outdoors: false, roomAllows: true }).label === "Punch", "a room where fighting is allowed offers it too");
ok(slot({ outdoors: false }).disabled && !slot({ outdoors: false }).run, "a room where it is not allowed offers nothing");
ok(slot({ busy: true }).disabled, "lying in the snow or on a ladder offers nothing");
ok(slot({ touch: false }).disabled, "with a keyboard F punches, so the wheel keeps quiet");

console.log(failed ? `SOME FAILED (${failed})` : "ALL OK");
if (failed) process.exit(1);
