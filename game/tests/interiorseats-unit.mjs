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
const benches = lay.seats.flatMap((q, i) => (q.type === "bench" && q.y > 0.8 ? [i] : [])).sort((a, b) => lay.seats[a].x - lay.seats[b].x);
const playerSeats = new Set();
const room = Object.create(InteriorSystem.prototype, {
  entry: { value: () => ({ lay, col }) },
  life: { value: { playerSeats, seatsTaken: new Set(), nearest: () => null } },
});
const SAUNA_FLOOR_Z = Math.max(...lay.seats.filter((q) => q.lauteet !== undefined).map((q) => q.z)) + 0.35;
const left = lay.seats[benches[0]];
const s = { interior: { id: "cabin1", x: left.x, z: left.z + 1.2, yaw: 0, seat: -1 } };
const offered = () => room.rawTarget(s)?.t.i;

ok(offered() === benches[0], "the place on the upper bench straight ahead is offered");
playerSeats.add(benches[0]);
const next = offered();
ok(next !== undefined && next !== benches[0] && lay.seats[next].lauteet !== undefined, "a friend sitting there makes it another one");
ok(room.rescore(s, { kind: "seat", i: benches[0] }) === null, "and an offer already on screen for that place goes away");

playerSeats.clear();
for (const [i, q] of lay.seats.entries()) {
  if (q.lauteet === undefined) continue;
  Object.assign(s.interior, { x: q.x, z: SAUNA_FLOOR_Z });
  ok(offered() === i, `the place ${q.x.toFixed(1)} m along on the ${q.y > 0.8 ? "upper" : "lower"} bench can be chosen from the floor in front of it`);
}

const stove = lay.props.find((q) => q.t === "kiuas");
for (const back of [0.8, 1.1, 1.4]) {
  Object.assign(s.interior, { x: stove.x - 0.1, z: stove.z + back });
  ok(room.rawTarget(s)?.t.p?.kind === "kiuas", `${back} m in front of the stove, facing it, E throws löyly`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
