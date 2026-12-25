import { readFileSync } from "node:fs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildArt } from "./helpers/art.mjs";
import { overlaps } from "./helpers/overlaps.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
export * as THREE from "three";
export { buildInterior } from "./src/interiors/build.ts";
export { makeLayout } from "./src/interiors/layout.ts";
export { MEET_SITES } from "./src/interiors/meetroom.ts";
export { airportLayout } from "./src/airport/layout.ts";
export { hutLayout } from "./src/hut/layout.ts";
export { cabinLayout } from "./src/cabins/layout.ts";
export { DECOR } from "./src/cabins/catalogue.ts";
export { FINDS } from "./src/fishnet/finds.ts";
export { venueHasTag } from "./src/place/venues.ts";
export { paintedPlan } from "./src/art/painted/room.ts";
export { municipalLayout } from "./src/art/kunta/rooms.ts";
`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { venues, buildings } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const LIMIT_CM2 = 200;
const areaOf = (id) => {
  const outline = buildings.find((b) => b.venueId === id)?.points ?? [];
  return Math.abs(M.THREE.ShapeUtils.area(outline.map(([x, y]) => new M.THREE.Vector2(x, y))));
};
const rooms = [
  ...venues.map(({ id, kind, name }) => M.makeLayout({ id, kind, name, area: areaOf(id), own: M.venueHasTag(id, "playerHotel") })),
  ...M.MEET_SITES.map(({ id, name }) => M.makeLayout({ id, kind: "hotel", name, area: 0 })),
  M.airportLayout(),
  M.hutLayout(9, true),
  M.hutLayout(0, false),
  M.cabinLayout(
    "cabin1",
    "Cabin",
    M.DECOR.map((d) => d.id),
    M.FINDS.map((f) => f.id),
  ),
];
let bad = 0;
const ok = (cond, msg) => {
  if (!cond) bad++;
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
};

const show = (o) =>
  `${o.cm2.toFixed(0)} cm2 near ${o.at.map((q) => q.toFixed(2)).join(" ")} facing ${o.facing.map((q) => q.toFixed(1)).join(" ")} (${o.paints.join(" and ")})`;
const LOOKS = { Painted: M.paintedPlan, "Comic strip": M.municipalLayout };
for (const [look, plan] of Object.entries(LOOKS)) {
  const clashes = rooms.flatMap((lay) => {
    const drawn = plan(lay);
    const { root, anims, dispose } = M.buildInterior(drawn);
    for (const move of anims) move({ t: 1.2, lampT: 1.2, dt: 1 / 60, beat: 0.5, bar: 4.1, songBar: 4.1, gig: true });
    const found = overlaps(M.THREE, root, drawn.rooms).filter((o) => o.cm2 >= LIMIT_CM2);
    dispose();
    return found.map((o) => `${lay.id} ${lay.name}: ${show(o)}`);
  });
  ok(rooms.length > 50 && !clashes.length, [`${look}: no two surfaces in the same place in ${rooms.length} rooms`, ...clashes].join("\n  "));
}

const { THREE } = M;
const hall = [{ x0: -3, x1: 3, z0: -3, z1: 3, h: 3 }];
const boxesClash = (...boxes) => {
  const root = new THREE.Group();
  for (const [size, at, color, turn = 0] of boxes) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color }));
    mesh.name = "interior-solid";
    mesh.position.set(...at);
    mesh.rotation.y = turn;
    root.add(mesh);
  }
  return Math.round(overlaps(THREE, root, hall).reduce((sum, o) => sum + o.cm2, 0));
};
const RED = "#a02020";
const BLUE = "#2020a0";
ok(
  boxesClash([[1, 1, 1], [0, 1.5, 0], RED], [[0.5, 0.5, 1], [0, 1.5, 0], BLUE]) === 5000,
  "a small box flush with the front and back of a big one is found, with its size",
);
ok(boxesClash([[1, 1, 1], [0, 1.5, 0], RED, 0.7], [[0.5, 0.5, 1], [0, 1.5, 0], BLUE, 0.7]) === 5000, "also when both are turned");
ok(boxesClash([[1, 1, 1], [0, 1.5, 0], RED], [[0.5, 0.5, 1.004], [0, 1.5, 0], BLUE]) === 0, "two millimetres apart is enough");
ok(boxesClash([[1, 1, 1], [0, 1.5, 0], RED], [[0.5, 0.5, 1], [0, 1.5, 0], RED]) === 0, "the same colour does not show");
ok(
  boxesClash([[1, 1, 1], [0, 1.5, 0], RED], [[0.5, 0.5, 1], [0, 1.5, 0], BLUE], [[2, 2, 2], [0, 1.5, 0], RED]) === 0,
  "what is shut inside something bigger is not seen",
);
process.exit(bad ? 1 : 0);
