import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildArt } from "./helpers/art.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `export { makeLayout } from "./src/interiors/layout.ts"; export { inkLayout } from "./src/art/manga/interiors.ts";`,
});
const { makeLayout, inkLayout } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const places = [
  ["bar", "Testi"],
  ["restaurant", "Testi"],
  ["hotel", "Testi"],
  ["sauna", "Testi"],
  ["cabin", "Testi"],
  ["club", "Taiga"],
  ["club", "Hissi"],
];
let strobes = 0;
for (const [kind, name] of places) {
  const today = makeLayout({ id: `t-${name}`, kind, name, area: 200 });
  const before = JSON.stringify(today);
  strobes += today.lights.filter((l) => l.fx === "strobe" || l.fx === "flicker").length;
  const ink = inkLayout(today);
  ok(JSON.stringify(today) === before, `${kind} ${name}: today's plan is not changed`);
  ok(
    !ink.lights.some((l) => (kind === "club" ? l.fx === "strobe" || l.fx === "flicker" : l.fx)),
    `${kind} ${name}: no lamp flashes whole walls between ink and paper`,
  );
  ok(ink.lights.length === today.lights.length, `${kind} ${name}: the same lamps`);
  const shape = (l) => JSON.stringify({ ...l, lights: 0, rooms: l.rooms.map((r) => ({ ...r, wall: 0, floor: 0 })) });
  ok(shape(ink) === shape(today), `${kind} ${name}: only wall and floor colours and lamps differ`);
  ok((ink.rooms[0].wall === today.rooms[0].wall) === (kind === "club"), `${kind} ${name}: walls are light except in clubs`);
}
const luma = (hex) => [1, 3, 5].reduce((sum, i, k) => sum + (parseInt(hex.slice(i, i + 2), 16) / 255) * [0.32, 0.53, 0.15][k], 0);
const arena = makeLayout({ id: "v40", kind: "club", name: "Areena", area: 900 });
ok(arena.music === "arena" && luma(arena.rooms[0].floor) < 0.1, "the arena has a near-black floor today");
ok(luma(inkLayout(arena).rooms[0].floor) > 0.2, "the arena floor is light enough that its darker boards do not print as black stripes");
ok(strobes > 2, "the test places have flashing lamps today");

if (bad) process.exit(1);
console.log("manga interiors: ok");
