// Node unit checks for the equipped thing (src/sim/equipped.ts): every kind, and which one wins when several apply.
import { build } from "esbuild";

const out = await build({
  entryPoints: [new URL("../src/sim/equipped.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { equipped, inHand, EQUIP_KINDS } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const is = (e, kind, id) => e.kind === kind && e.id === id;

const base = () => ({ player: { mode: "walk" } });
const drink = { item: "beer", sips: 3, total: 5 };
const smoke = { drags: 4, burn: 60 };
const withHands = (o = {}) => ({ ...base(), carry: { hand: o.hand ?? null, smoke: o.smoke ?? null }, crime: { weapon: o.weapon ?? null } });

ok(is(equipped(base()), "empty", null), "a fresh state (no carry, no crime) has empty hands");
ok(is(equipped(withHands()), "empty", null), "empty carry and crime state: empty hands");
ok(is(equipped(withHands({ hand: drink })), "drink", "beer"), "a drink in hand");
ok(is(equipped(withHands({ hand: { item: "beer", sips: 0, total: 5 } })), "drink", "beer"), "an empty bottle is still the drink");
ok(is(equipped(withHands({ smoke })), "smoke", null), "a lit cigarette");
ok(is(equipped(withHands({ weapon: { id: "chair", dur: 3 } })), "weapon", "chair"), "an improvised weapon");
ok(is(equipped(withHands({ weapon: { id: "snowball", dur: 1 } })), "snowball", "snowball"), "a snowball");
ok(is(equipped(withHands({ weapon: { id: "pistol", dur: 999 } })), "gun", "pistol"), "a drawn gun");
ok(is(equipped(base(), { sled: "tube" }), "sled", "tube"), "a carried snow tube");

ok(is(equipped(withHands({ hand: drink, smoke })), "drink", "beer"), "drink beats a cigarette");
ok(is(equipped(withHands({ hand: drink }), { sled: "toboggan" }), "drink", "beer"), "drink beats a carried sled");
ok(is(equipped(withHands({ smoke }), { sled: "toboggan" }), "sled", "toboggan"), "a carried sled beats a cigarette");
ok(is(equipped(withHands({ weapon: { id: "fish", dur: 2 }, smoke })), "weapon", "fish"), "a weapon beats a cigarette");
ok(is(equipped(withHands({ weapon: { id: "shotgun", dur: 999 }, smoke }), { sled: "tube" }), "gun", "shotgun"), "a gun beats the rest of the hands");

const vehicle = (id, kind) => ({ id, kind });
const drive = (o) => ({ ...withHands({ hand: drink }), player: { mode: "drive" }, drive: { vehicles: [], current: -1, ride: null, taxi: null, ...o } });
ok(is(equipped(drive({ vehicles: [vehicle(3, "car"), vehicle(7, "snowmobile")], current: 7 })), "ride", "snowmobile"), "driving: the vehicle you drive");
ok(is(equipped(drive({ ride: { kind: "van" } })), "ride", "van"), "a passenger in another player's van");
ok(is(equipped(drive({ taxi: { phase: "riding" } })), "ride", "taxi"), "a taxi passenger");
ok(is(equipped({ ...base(), player: { mode: "drive" } }), "ride", "car"), "drive mode without drive state is still a ride");
ok(is(equipped({ ...withHands({ weapon: { id: "pistol", dur: 999 } }), player: { mode: "lift" } }), "ride", "lift"), "the lift beats a gun");
for (const mount of ["reindeer", "husky", "sleigh"])
  ok(is(equipped(withHands({ hand: drink }), { mount, sled: "tube" }), "ride", mount), `riding a ${mount} beats the hands`);
ok(is(equipped(withHands({ hand: drink }), { mount: null, sled: null }), "drink", "beer"), "null context fields are ignored");

ok(is(inHand({ ...withHands({ hand: drink }), player: { mode: "lift" } }), "drink", "beer"), "inHand ignores the lift");
ok(is(inHand(withHands({ weapon: { id: "chair", dur: 3 } }), { mount: "reindeer" }), "weapon", "chair"), "inHand ignores the reindeer");

const slot = { kind: "empty", id: null };
const got = equipped(withHands({ hand: drink }), null, slot);
ok(got === slot && is(slot, "drink", "beer"), "fills and returns the caller's object");
equipped(base(), null, slot);
ok(is(slot, "empty", null), "reusing the object clears the id");
ok(EQUIP_KINDS.length === new Set(EQUIP_KINDS).size && EQUIP_KINDS.includes("ride"), "EQUIP_KINDS lists each kind once");

console.log(bad ? `\n${bad} FAILED` : "\nall equipped checks passed");
process.exit(bad ? 1 : 0);
