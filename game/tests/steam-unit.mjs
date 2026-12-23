import { build } from "./helpers/build.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { installStorageStub } from "./helpers/browser.mjs";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "levi-steam-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { driftSteam, steamPlace, turnBack, undressedAt } from "./src/interiors/steam.ts";`,
      `export { makeLayout } from "./src/interiors/layout.ts";`,
      `export { cabinLayout } from "./src/cabins/layout.ts";`,
      `export { BufferGeometry, BufferAttribute, Points } from "three";`,
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  logLevel: "silent",
});
installStorageStub();
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const COUNT = 70;
const seeds = Array.from({ length: COUNT }, (_, i) => [(i % 7) / 7, (i % 10) / 10, (i % 9) / 9]);
const places = { cabin: g.cabinLayout("cabin1", "Kelo cabin", []), "public sauna": g.makeLayout({ id: "s", kind: "sauna", name: "Sauna", area: 0 }) };
for (const [name, lay] of Object.entries(places)) {
  const place = g.steamPlace(lay);
  const room = lay.rooms.find((r) => r.name === "Sauna");
  const geometry = new g.BufferGeometry();
  const pos = new g.BufferAttribute(new Float32Array(COUNT * 3), 3);
  geometry.setAttribute("position", pos);
  const steam = new g.Points(geometry);
  steam.userData = { place, seeds };
  let out = 0;
  for (let t = 0; t < 20; t += 0.25) {
    g.driftSteam(steam, t);
    for (let i = 0; i < COUNT; i++) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      if (!(x > room.x0 && x < room.x1 && z > room.z0 && z < room.z1 && y > 0 && y <= room.h + 1e-6)) out++;
    }
  }
  ok(out === 0, `in the ${name} the steam stays in the sauna room`);
}
ok(g.steamPlace(g.makeLayout({ id: "m", kind: "cabin", name: "Mökki", area: 0 })) === null, "Teemu's sauna, which is never ready, makes none");
ok(g.turnBack(1.5, 0, 1) === 0.5 && g.turnBack(-0.25, 0, 1) === 0.25 && g.turnBack(9, 0, 1) === 0, "steam turns back at a wall");

const { cabin } = places;
const bath = places["public sauna"];
const benches = cabin.seats.filter((q) => q.lauteet !== undefined);
ok(benches.length > 0 && benches.every((q) => g.undressedAt(cabin, q.x, q.z)), "everybody on the cabin's sauna bench has undressed");
const others = cabin.seats.filter((q) => q.lauteet === undefined);
ok(others.length > 0 && others.every((q) => !g.undressedAt(cabin, q.x, q.z)), "people on the cabin's sofa and bed wear their own clothes");
ok(!g.undressedAt(cabin, cabin.spawn.x, cabin.spawn.z), "and so do people who come in at the cabin's door");
const hole = bath.props.find((q) => q.t === "iceHole");
ok(
  [bath.spawn, hole, ...bath.seats].every((q) => g.undressedAt(bath, q.x, q.z)),
  "the public sauna undresses people from its door to the ice hole",
);
const hotel = g.makeLayout({ id: "h", kind: "hotel", name: "Hotel", area: 0 });
ok(!g.undressedAt(hotel, hotel.spawn.x, hotel.spawn.z), "a hotel does not");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
