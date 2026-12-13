// Node unit checks for the Kittilä airport arrival (src/airport): the lost bag, the rides and the hall's layout.
import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "esbuild";

installStorageStub();
// a stub that remembers, for the invite's flags
const kept = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k) },
});
const out = await build({
  stdin: {
    contents: `export * from "./src/airport/model.ts"; export * from "./src/airport/layout.ts"; export * from "./src/airport/invite.ts"; export { makeCollider } from "./src/interiors/layout.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

check(!m.playedArrival() && !m.invited(), "an existing player has neither flown in nor been invited yet");
m.markInvited();
check(m.invited() && !m.playedArrival(), "being invited is remembered without counting as having flown in");
m.markPlayed();
check(m.playedArrival(), "flying in once is remembered");

const a = m.newAirport(12345);
check(a.bag === "waiting" && /^KTTAY\d{5}$/.test(a.ref), "a new trip's bag is waiting, with a reference");
check(m.newAirport(12345).ref === a.ref && m.newAirport(999).ref !== a.ref, "the reference follows the seed");
check(!m.report(a) && a.bag === "waiting", "nothing to report before the belt has stopped");
const b = m.newAirport(7);
check(m.beltStops(b) && b.bag === "lost", "the belt stops without your bag");
check(!m.beltStops(b), "the belt stops only once");
check(m.report(b) && b.bag === "reported", "the desk files the report");
check(!m.report(b), "a second report changes nothing");
const c = m.newAirport(8);
m.leave(c, "bus");
check(c.bag === "lost" && c.ride === "bus", "walking out without watching the belt loses the bag all the same");
const d = m.newAirport(9);
m.beltStops(d);
m.report(d);
m.leave(d, "taxi");
check(d.bag === "reported" && d.ride === "taxi", "leaving keeps a reported bag reported");
check(m.inAirport({ interior: { id: "airport" } }) && !m.inAirport({ interior: null }), "inAirport reads the interior id");

check(m.RIDES.length >= 2 && m.RIDES.every((r) => r.price > 0 && r.label && r.caption), "every ride has a price, a label and a caption");
check(m.RIDES[0].price < m.RIDES[1].price, "the bus is cheaper than the taxi");
const keyless = (t) => !/\b(press|tap|click)\b|\[E\]|\bE to\b/i.test(t);
const lines = Object.values(m.LINES).map((v) => (typeof v === "function" ? v("KTTAY12345") : v));
check(lines.every(keyless), "the hall's lines name no keys, so they read the same on a phone");

// the hall
const lay = m.airportLayout();
check(lay.id === "airport", "the hall's id is the airport id");
check(JSON.stringify(m.airportLayout()) === JSON.stringify(lay), "the same hall every time");
const col = m.makeCollider(lay);
const free = (x, z) => {
  const p = { x, z };
  col.collide(p, 0.3);
  return Math.hypot(p.x - x, p.z - z) < 1e-6;
};
check(free(lay.spawn.x, lay.spawn.z), "the spawn is clear of walls and props");
check(free(m.DOORS_AT.x, m.DOORS_AT.z), "the spot in front of the doors is walkable");
check(free(m.DESK_AT.x, m.DESK_AT.z), "the spot in front of the desk is walkable");
const beltSpot = { x: m.BELT.x, z: m.BELT.z + m.BELT.d / 2 + 0.8 };
check(free(beltSpot.x, beltSpot.z) && m.beltDistance(beltSpot.x, beltSpot.z) < m.BELT_REACH, "there is room to stand at the belt within reach");
check(m.beltDistance(m.BELT.x, m.BELT.z) === 0, "inside the oval is distance 0");
check(m.beltDistance(lay.spawn.x, lay.spawn.z) > m.BELT_REACH, "the belt is not in reach from the spawn");
const fwd = { x: -Math.sin(lay.spawn.yaw), z: -Math.cos(lay.spawn.yaw) };
const toBelt = { x: m.BELT.x - lay.spawn.x, z: m.BELT.z - lay.spawn.z };
check((fwd.x * toBelt.x + fwd.z * toBelt.z) / Math.hypot(toBelt.x, toBelt.z) > 0.9, "the spawn faces belt 1");
check(lay.points.every((p) => p.kind !== "exit") && col.exitZones.length === 0, "no plain exit, by prompt or by walking: the doors offer the rides instead");
check(lay.lights.length <= 4, "at most four lights");

if (failures) {
  console.log(`${failures} airport check(s) failed`);
  process.exit(1);
}
