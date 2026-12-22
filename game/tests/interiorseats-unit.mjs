import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `export { InteriorSystem } from "./src/interiors/index.ts"; export { makeCollider } from "./src/interiors/layout.ts"; export { cabinLayout } from "./src/cabins/layout.ts";`,
});
const { InteriorSystem, makeCollider, cabinLayout } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const lay = cabinLayout("cabin1", "Kelo cabin", []);
const col = makeCollider(lay);
const benches = lay.seats.flatMap((q, i) => (q.type === "bench" ? [i] : [])).sort((a, b) => lay.seats[a].x - lay.seats[b].x);
const playerSeats = new Set();
const room = Object.create(InteriorSystem.prototype, {
  entry: { value: () => ({ lay, col }) },
  life: { value: { playerSeats, seatsTaken: new Set(), nearest: () => null } },
});
const left = lay.seats[benches[0]];
const s = { interior: { id: "cabin1", x: left.x, z: left.z + 1, yaw: 0, seat: -1 } };
const offered = () => room.rawTarget(s)?.t.i;

ok(offered() === benches[0], "the nearest place on the bench is offered");
playerSeats.add(benches[0]);
ok(offered() === benches[1], "a friend sitting there makes it the next one");
ok(room.rescore(s, { kind: "seat", i: benches[0] }) === null, "and an offer already on screen for that place goes away");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
