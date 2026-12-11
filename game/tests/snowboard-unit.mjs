// Node unit checks for the rentable snowboard (src/sim/board.ts, src/sim/skiHire.ts, src/sim/skiStash.ts, the
// rental counter in src/sim/commands.ts) and how a board handles against skis in src/sim/physics.ts, with
// SNOWBOARD_ENABLED switched on for the bundle.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const out = await build({
  stdin: {
    contents: [
      `export { step } from "./src/sim/index.ts";`,
      `export { newState, TICK } from "./src/sim/state.ts";`,
      `export { onBoard } from "./src/sim/board.ts";`,
      `export { skiHireMenu, deliveryQuote, applySkiHireCommand } from "./src/sim/skiHire.ts";`,
      `export { venueMenu } from "./src/sim/items.ts";`,
      `export { driveOf } from "./src/sim/vehicle.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "snowboard-on",
      setup(b) {
        b.onLoad({ filter: /src[\\/]flags\.ts$/ }, (a) => ({
          contents: readFileSync(a.path, "utf8").replace(/SNOWBOARD_ENABLED: boolean = false/, "SNOWBOARD_ENABLED: boolean = true"),
          loader: "ts",
        }));
      },
    },
  ],
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { step, newState, TICK, onBoard, skiHireMenu, deliveryQuote, applySkiHireCommand, venueMenu, driveOf } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// open snow by default; `piste` puts the whole world on a groomed run
const world = (piste = false) => ({
  features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [] },
  heightAt: () => 0,
  normalAt: (_x, _z, o) => ((o.x = 0), (o.y = 1), (o.z = 0), o),
  pisteAt: () => (piste ? { id: "p1" } : null),
  isOnRoad: () => false,
  collide: () => false,
  liftPath: () => null,
});
const W = world();
const input = (o = {}) => ({ forward: 0, right: 0, run: false, jump: false, jumpHeld: false, jumpCharge: false, jumpRelease: false, camYaw: 0, ...o });
const run = (s, cmds, w = W) => step(s, input(), cmds, w, TICK);
const fresh = () => {
  const s = newState(0, 0, 11);
  s.player.mode = "walk";
  s.stats.money = 500;
  return s;
};

// --- buying ---
ok(
  venueMenu("rental").some((m) => m.id === "boardrental") && venueMenu("booth").some((m) => m.id === "boardrental"),
  "the rental shop and the lift ticket booths sell a snowboard",
);
let s = fresh();
ok(
  skiHireMenu(s).some((m) => m.id === "boardrental"),
  "the SkiBuddy hut counter sells a snowboard",
);
run(s, [{ type: "buy", item: "boardrental" }]);
ok(s.stats.hasSkis && s.stats.board === true && s.stats.skiRental === "board" && onBoard(s), "renting a snowboard gives you a board on a board contract");
ok(s.stats.money === 455, `a snowboard costs the same as downhill skis (€${500 - s.stats.money})`);
run(s, [{ type: "buy", item: "boardrental" }]);
ok(s.stats.money === 455, "a second board is refused, not charged");
run(s, [{ type: "buy", item: "rental" }]);
ok(s.stats.hasSkis && !s.stats.board && s.stats.skiRental === "downhill" && !onBoard(s), "renting skis with a board swaps the board for skis");
run(s, [{ type: "buy", item: "boardrental" }]);
ok(onBoard(s), "and back again");
run(s, [{ type: "buy", item: "xcskate" }]);
ok(s.stats.xcSkis === "skate" && !onBoard(s), "XC skis replace the board too");

s = fresh();
driveOf(s).skis = { itemId: 1, label: "borrowed skis", kind: "normal" };
s.stats.hasSkis = true;
run(s, [{ type: "buy", item: "boardrental" }]);
ok(s.stats.money === 500 && !s.stats.board, "no board rental while wearing a borrowed pair (it would be lost with them)");

// --- stash and re-issue keep it a board ---
s = fresh();
run(s, [{ type: "buy", item: "boardrental" }]);
run(s, [{ type: "skiHire", a: "stash", x: 1, z: 0, yaw: 0, rack: false }]);
ok(!s.stats.hasSkis && !onBoard(s), "a planted board leaves you without one");
run(s, [{ type: "skiHire", a: "fetchStash" }]);
ok(s.stats.hasSkis && onBoard(s), "pulling it out of the snow gives the board back, not skis");
s.stats.hasSkis = false;
run(s, []);
ok(!s.stats.board, "losing the pair forgets that it was a board");
const menu = skiHireMenu(s);
ok(
  menu.some((m) => m.id === "skihire:reissue" && /snowboard/.test(m.label)),
  "the counter offers a fresh board on the board contract",
);
run(s, [{ type: "skiHire", a: "reissue" }]);
ok(onBoard(s), "the re-issue is a board");

// --- SkiBuddy delivery ---
s = fresh();
run(s, [{ type: "buy", item: "rental" }]);
const q = deliveryQuote(s, "board", true, 15);
ok(q.skis === 45 && q.pass > 0 && !q.nothing, "SkiBuddy quotes a board (and a pass) to someone holding skis");
applySkiHireCommand(s, { type: "skiHire", a: "deliver", kind: "board", pass: true, fee: 15 }, W);
ok(onBoard(s) && s.stats.hasLiftPass, "the courier hands over a board and a lift pass");
ok(deliveryQuote(s, "board", true, 15).nothing, "nothing left to bring once you have both");

// --- handling: a board against skis ---
function ride(board, { piste = false, v0 = 0, forward = 0, secs = 3 } = {}) {
  const s = fresh();
  run(s, [{ type: "buy", item: board ? "boardrental" : "rental" }]);
  run(s, [{ type: "toggleSkis" }]);
  const p = s.player;
  p.yaw = 0;
  p.vz = -v0;
  const w = world(piste);
  for (let i = 0; i < secs / TICK; i++) step(s, input({ forward }), [], w, TICK);
  return { mode: p.mode, v: Math.hypot(p.vx, p.vz), d: Math.hypot(p.x, p.z) };
}
const powderSki = ride(false, { v0: 8 });
const powderBoard = ride(true, { v0: 8 });
ok(powderSki.mode === "ski" && powderBoard.mode === "ski", "both ride");
ok(powderBoard.d > powderSki.d * 1.1, `a board glides further in deep snow (${powderBoard.d.toFixed(1)} m against ${powderSki.d.toFixed(1)} m)`);
const pisteSki = ride(false, { v0: 8, piste: true });
const pisteBoard = ride(true, { v0: 8, piste: true });
ok(Math.abs(pisteBoard.d - pisteSki.d) < 0.01, "on a groomed piste they glide the same");
const pushSki = ride(false, { forward: 1, piste: true, secs: 4 });
const pushBoard = ride(true, { forward: 1, piste: true, secs: 4 });
ok(
  pushBoard.d < pushSki.d * 0.85 && pushBoard.d > 0.5,
  `pushing along the flat is slower on a board (${pushBoard.d.toFixed(1)} m against ${pushSki.d.toFixed(1)} m)`,
);
const brakeSki = ride(false, { forward: -1, v0: 10, piste: true, secs: 1 });
const brakeBoard = ride(true, { forward: -1, v0: 10, piste: true, secs: 1 });
ok(brakeBoard.v < brakeSki.v, `S stops a board harder than a snowplough (${brakeBoard.v.toFixed(1)} m/s against ${brakeSki.v.toFixed(1)} m/s)`);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
