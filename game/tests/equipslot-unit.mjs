import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/equip/slot.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { slotIcon, slotVerb, slotName, skisHint } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const E = (kind, id = null) => ({ kind, id });
const name = (e) =>
  slotName(
    e,
    (d) => `drink:${d}`,
    (w) => `w:${w}`,
  );

ok(skisHint("Skis on") === "Skis on" && skisHint("Snowboard off") === "Snowboard off", "the C hint says what C does");
ok(skisHint("") === "" && skisHint(null) === "", "a silent or missing C action shows no C hint");
ok(slotIcon(E("empty")) === "hand" && slotVerb(E("empty"), "use:fists", "") === "Punch", "empty hands: a hand and Punch");
ok(slotVerb(E("empty"), null, null) === "", "empty hands where Q does nothing (the lift): no verb");
ok(slotVerb(E("empty"), "skis", "Skis on") === "Skis on", "empty hands next to skis: the slot says what Q really does");
ok(slotIcon(E("drink", "beer")) === "drink" && slotVerb(E("drink", "beer"), "use:item", "Sip your beer (3/4)") === "Sip", "a drink: Sip");
ok(slotVerb(E("drink", "beer"), "use:item", "Put the empty glass down", "put") === "Put down", "an empty glass: Put down");
ok(slotVerb(E("drink", "beer"), "use:item", "Drag (4 left)", "drag") === "Drag", "a drink and a smoke, drag turn: Drag");
ok(name(E("drink", "beer")) === "drink:beer", "a drink is named");
ok(slotIcon(E("snowball", "snowball")) === "ball" && slotVerb(E("snowball", "snowball"), "use:item", "Throw the snowball") === "Throw", "a snowball: Throw");
ok(slotIcon(E("weapon", "chair")) === "weapon" && slotVerb(E("weapon", "chair"), "use:item", "Swing the chair") === "Swing", "a weapon: Swing");
ok(slotVerb(E("weapon", "slingshot"), "use:item", "") === "Shoot", "a slingshot: Shoot");
ok(slotVerb(E("weapon", "ice"), "use:item", "") === "Throw", "a chunk of ice can only be thrown: Throw");
ok(
  slotIcon(E("gun", "rifle")) === "gun" && slotVerb(E("gun", "rifle"), "use:gun", "Fire the rifle") === "Fire" && name(E("gun", "rifle")) === "w:rifle",
  "a gun: Fire",
);
ok(slotIcon(E("smoke")) === "smoke" && slotVerb(E("smoke"), "use:item", "Drag (5 left)") === "Drag", "a cigarette: Drag");
ok(
  slotIcon(E("sled", "tube")) === "sled" && slotVerb(E("sled", "tube"), "sled:drop", "Put the snow tube down") === "Put the snow tube down",
  "a carried sled: its own Q label",
);
ok(slotIcon(E("ride", "car")) === "car" && slotVerb(E("ride", "car"), "drive", "Horn") === "Horn", "the car: Horn");
ok(slotIcon(E("ride", "lift")) === "lift" && name(E("ride", "lift")) === "chairlift", "the lift: a chairlift");
ok(slotVerb(E("ride", "reindeer"), "ride:pat", "Pat the reindeer") === "Pat the reindeer", "the reindeer: Pat");
ok(slotVerb(E("ride", "car"), "conga:stop:q", "<b>Q</b> Stop (now)") === "Q Stop", "markup and a trailing count are dropped");
ok(name(E("ride", "police")) === "police car" && name(E("empty")) === "empty hands", "names for rides and empty hands");

console.log(failed ? `SOME FAILED (${failed})` : "ALL OK");
if (failed) process.exit(1);
