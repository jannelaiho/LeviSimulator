// Node unit checks for src/sim/hotelStart.ts (the title's "Start at <hotel>" entry): when a saved trip may start at
// the hotel's door, and that the teleport it queues moves only the player (money, items, quests, the clock stay).
//   node tests/hotelstart-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { newState, serialize, deserialize } from "./src/sim/state.ts"; export { hotelStartBlock, HOTEL_BLOCK_TEXT } from "./src/sim/hotelStart.ts"; export { applyCommand } from "./src/sim/commands.ts"; export { driveOf } from "./src/sim/vehicle.ts"; export { setCarried } from "./src/sim/stolenSkis.ts"; export { STAR1_HEAT } from "./src/sim/wanted.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { newState, serialize, deserialize, hotelStartBlock, HOTEL_BLOCK_TEXT, applyCommand, driveOf, setCarried, STAR1_HEAT } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

/** a saved trip far from the hotel, on foot, nothing going on (round-tripped through a save like the title reads it) */
const saved = (edit = () => {}) => {
  const s = newState(900, 400, 7);
  edit(s);
  return deserialize(serialize(s));
};

ok(hotelStartBlock(saved()) === null, "on foot, nobody after you: the hotel start is allowed");
ok(hotelStartBlock(saved((s) => (s.player.mode = "ski"))) === null, "on skis: allowed");
ok(hotelStartBlock(saved((s) => (s.player.mode = "inside"))) === null, "inside a venue: allowed (the door is outside)");

const wanted = saved((s) => {
  s.wanted = { phase: "search", level: 1, unseen: 3, lx: 0, lz: 0, t: 1, reason: "", driveHeat: 0, msgCd: 0, liftMsg: false, handoff: null, arrests: 0 };
});
ok(hotelStartBlock(wanted) === "wanted", "searched for by the poliisi: refused");
ok(hotelStartBlock(saved((s) => (s.brawl = { ...(s.brawl ?? {}), heat: STAR1_HEAT + 1 }))) === "wanted", "brawl heat worth a star: refused");
ok(hotelStartBlock(saved((s) => (driveOf(s).police = { phase: "chase" }))) === "wanted", "a poliisi van on your tail: refused");
ok(hotelStartBlock(saved((s) => (s.player.mode = "drive"))) === "vehicle", "driving: refused");
ok(hotelStartBlock(saved((s) => (s.player.mode = "lift"))) === "vehicle", "on a lift: refused");
ok(hotelStartBlock(saved((s) => (driveOf(s).ride = { host: 3 }))) === "vehicle", "a passenger in someone's car: refused");
ok(hotelStartBlock(saved((s) => setCarried(s, { itemId: 5, label: "Fischer pair" }))) === "stolen", "carrying a stolen pair: refused");
ok(hotelStartBlock(saved((s) => (driveOf(s).skis = { itemId: 6, label: "Atomic pair" }))) === "stolen", "wearing a stolen pair: refused");
ok(hotelStartBlock(saved((s) => (s.ice = { swim: { t: 4 }, rescue: null }))) === "ice", "swimming in an ice hole: refused");
ok(hotelStartBlock(saved((s) => (s.ice = { swim: null, rescue: { applied: false } }))) === "ice", "being rescued from the ice: refused");
const coat = (at, inside) => (s) => {
  s.coat = { at, name: "Hullu Poro", ticket: 12, day: 1, chill: 0, sweat: 0, warned: false, was: null, stage: 0, cd: 0 };
  s.player.mode = "inside";
  s.interior = { id: inside };
};
ok(hotelStartBlock(saved(coat("v3", "v3"))) === "coat", "inside the venue holding your jacket: refused");
ok(hotelStartBlock(saved(coat("v3", "v7"))) === null, "jacket in another venue's coat check: allowed (you already left it)");
ok(hotelStartBlock(saved((s) => (s.player.mode = "crashed"))) === "busy", "lying in the snow after a crash: refused");
ok(hotelStartBlock(saved((s) => (s.brawl = { ...(s.brawl ?? {}), heat: 0, putka: { applied: true } }))) === "busy", "in the putka: refused");
ok(hotelStartBlock(saved((s) => (s.shotski = { run: { t: 1 }, seq: 0, nearT: 0, near: false }))) === "busy", "mid shot-ski: refused");
ok(
  deserialize(serialize({ ...newState(0, 0, 1), blackout: { t: 1, applied: false } })).blackout === null,
  "a loaded save never holds a blackout (so it needs no check)",
);
ok(
  ["wanted", "vehicle", "stolen", "ice", "coat", "busy"].every((k) => typeof HOTEL_BLOCK_TEXT[k] === "string" && HOTEL_BLOCK_TEXT[k].length > 0),
  "every refusal has a reason to show",
);

// the queued teleport: only the player moves
const s = saved((q) => {
  q.stats.money = 321;
  q.player.mode = "inside";
  q.interior = { id: "v3" };
});
const before = JSON.parse(serialize(s));
const W = { heightAt: () => 12 };
applyCommand(s, { type: "teleport", x: -1433.3, z: -1826.6, yaw: 1 }, W);
const after = JSON.parse(serialize(s));
ok(s.player.x === -1433.3 && s.player.z === -1826.6 && s.player.y === 12 && s.player.yaw === 1, "the teleport puts the player at the door");
ok(s.player.mode === "walk" && s.interior === null, "out of the venue, on foot");
for (const k of ["time", "stats", "quests", "carry", "drive", "record"]) ok(JSON.stringify(after[k]) === JSON.stringify(before[k]), `${k} untouched`);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
