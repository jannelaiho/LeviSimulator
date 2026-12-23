import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

installBrowserStubs();
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export * as THREE from "three";
export { surfaceOf, surfaceAttributes, surfacePixels, surfaceMaterial, TILE, LOG_COURSE, UV_RANGE } from "./src/interiors/surfaces.ts";
export { buildInterior } from "./src/interiors/build.ts";
export { makeLayout, Rand } from "./src/interiors/layout.ts";
export { airportLayout } from "./src/airport/layout.ts";
export { meetLayout } from "./src/interiors/meetroom.ts";
export { cabinLayout } from "./src/cabins/layout.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { THREE } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const wood = ["#6a3f22", "#3b2414", "#7a5230", "#5e3d24", "#d8a868", "#c8945a", "#8a6a4a"];
ok(
  wood.every((c) => M.surfaceOf(c, 1) === "wood"),
  "counter, table, floor and sauna browns get wood grain",
);
const other = ["#b8bcc0", "#d8b040", "#c9a23a", "#7a1a2a", "#6b2f2a", "#4a7a9a", "#f4f4f4", "#141418", "#ff7a1a"];
ok(
  other.every((c) => M.surfaceOf(c, 1) === "none"),
  "steel, brass, leather, lockers, porcelain and orange plastic do not",
);
ok(M.surfaceOf("#6a3f22", 0.1) === "none", "a small brown thing stays plain");

const box = new THREE.BoxGeometry(1, 1, 1);
const span = (attr, item, face) => {
  const v = [0, 1, 2, 3].map((i) => attr.getComponent(face * 4 + i, item) * M.UV_RANGE);
  return Math.max(...v) - Math.min(...v);
};
const near = (a, b) => Math.abs(a - b) < 0.002;
const TOP = 2;
const FRONT = 4;
{
  const { grain, surf } = M.surfaceAttributes(box, [2.4, 0.04, 0.22], [0, 0, 0], "#6a3f22", {});
  ok(near(span(grain, 0, TOP), 2.4 / M.TILE.wood[0]) && near(span(grain, 1, TOP), 0.22 / M.TILE.wood[1]), "grain runs along a board's length");
  ok(surf.getX(0) > 0 && surf.getY(0) + surf.getZ(0) + surf.getW(0) === 0, "a board reads only the pine channel");
}
{
  const wall = { surface: "log", grain: 0 };
  const { grain } = M.surfaceAttributes(box, [1, 2.7, 0.12], [40, 1.35, 0], "#a06a3a", wall);
  const pos = box.getAttribute("position");
  const courses = [0, 1, 2, 3].map((i) => {
    const y = pos.getY(FRONT * 4 + i) * 2.7 + 1.35;
    return grain.getY(FRONT * 4 + i) * M.UV_RANGE * 4 - y / M.LOG_COURSE;
  });
  ok(
    courses.every((c) => Math.abs(c - Math.round(c)) < 0.01),
    "logs line up with the grooves whatever the wall's shape",
  );
}

{
  const px = M.surfacePixels(64);
  const mean = [0, 0, 0, 0];
  for (let i = 0; i < px.length; i++) mean[i & 3] += px[i] / (px.length / 4) / 255;
  ok(
    mean.every((m) => Math.abs(m - 0.5) < 0.02),
    `every surface averages mid-grey, so rooms keep their brightness (${mean.map((m) => m.toFixed(3))})`,
  );
}

{
  const m = M.surfaceMaterial();
  const lib = THREE.ShaderLib.lambert;
  const sh = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  m.onBeforeCompile(sh);
  ok(
    ["attribute vec4 aGrain", "vSurf = aSurf"].every((t) => sh.vertexShader.includes(t)) &&
      ["uniform sampler2D uSurfaces", "float relief", "lampSheen +="].every((t) => sh.fragmentShader.includes(t)),
    "every shader patch still finds its place in three's shader",
  );
}

{
  const { venues } = JSON.parse(readFileSync(ROOT + "public/world/features.json", "utf8"));
  const seen = new Set();
  for (const v of venues) {
    if (seen.has(v.kind)) continue;
    seen.add(v.kind);
    const lay = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: v.area ?? 200 });
    const built = M.buildInterior(lay);
    const solid = [];
    built.root.traverse((o) => o.name === "interior-solid" && solid.push(o.geometry));
    const whole = solid.every((g) => {
      const n = g.getAttribute("position").count;
      return g.getAttribute("aGrain")?.count === n && g.getAttribute("aSurf")?.count === n;
    });
    const used = [0, 1, 2, 3].filter((k) => solid.some((g) => g.getAttribute("aSurf").array.some((s, i) => (i & 3) === k && s > 0)));
    ok(solid.length > 0 && whole && used.length > 0, `${v.kind}: every solid mesh carries its surfaces (${used})`);
    built.dispose();
  }
}

{
  const LOGS = "boards logs panels";
  const TILES = "tiles plaster plaster";
  const PAINTED = "paintedBoards plaster plaster";
  const CLUB = "smooth plaster plaster";
  const KNOWN = {
    "Bar apres": LOGS,
    "Bar pub": "boards panels panels",
    "Bar karaoke": PAINTED,
    WC: TILES,
    Games: LOGS,
    "Dining room": LOGS,
    Kitchen: TILES,
    Café: "boards plaster plaster",
    Grilli: TILES,
    Lobby: LOGS,
    Room: "boards plaster plaster",
    Club: CLUB,
    Toilets: TILES,
    "Ice bar": TILES,
    Hissi: LOGS,
    Areena: PAINTED,
    "Panorama hall": "boards panels panels",
    "Fell buffet": "boards plaster panels",
    Shop: "slabs plaster plaster",
    Rental: PAINTED,
    "Changing room": LOGS,
    Sauna: LOGS,
    Avanto: "snow none none",
    Mökki: LOGS,
    "Kittilä Airport · Arrivals": "paintedBoards plaster panels",
    Kokoustila: "carpet plaster plaster",
  };
  const { venues } = JSON.parse(readFileSync(ROOT + "public/world/features.json", "utf8"));
  const lays = venues.map((v) => M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: v.area ?? 200 }));
  for (const style of ["apres", "pub", "karaoke"]) lays.push(M.makeLayout({ id: style, kind: "bar", name: "Testi", area: 200, style }));
  for (const kind of ["hotel", "shop", "rental", "sauna"]) lays.push(M.makeLayout({ id: `plain-${kind}`, kind, name: "Testi", area: 200 }));
  for (const name of ["Testi", "Testikahvila", "Testigrilli"]) lays.push(M.makeLayout({ id: name, kind: "restaurant", name, area: 200 }));
  lays.push(M.airportLayout(), M.meetLayout({ id: "meet", kind: "hotel", name: "Testi", area: 0 }, new M.Rand(1), 1), M.cabinLayout("cabin1:x", "Mökki", []));
  const seen = new Set();
  const wrong = new Set();
  for (const lay of lays)
    for (const r of lay.rooms) {
      const key = r.name === "Bar" ? `Bar ${lay.style}` : r.name;
      if (r.paint) continue;
      const { floor, wall, ceil } = r.built;
      seen.add(key);
      if (KNOWN[key] !== `${floor} ${wall} ${ceil}`) wrong.add(`${key}: ${floor} ${wall} ${ceil}`);
    }
  ok(!wrong.size, `every room is made of what it was made of before rooms named it (${[...wrong].join(", ")})`);
  const missing = Object.keys(KNOWN).filter((k) => !seen.has(k));
  ok(!missing.length, `every known room was looked at (${missing.join(", ")})`);

  const FLOOR_TOP = 0.002;
  const make = (lay) => {
    const built = M.buildInterior(lay);
    const hash = createHash("sha256");
    built.root.traverse((o) => {
      if (o.name !== "interior-solid") return;
      const pos = o.geometry.getAttribute("position");
      const surf = o.geometry.getAttribute("aSurf");
      hash.update(new Uint8Array(pos.array.buffer));
      for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - FLOOR_TOP) < 5e-4) hash.update(`${surf.getX(i)} ${surf.getZ(i)} ${surf.getW(i)};`);
    });
    built.dispose();
    return hash.digest("hex");
  };
  const repaint = (lay, color) => ({ ...lay, rooms: lay.rooms.map((r) => ({ ...r, floor: color, wall: color, ceil: color })) });
  const picked = new Map();
  for (const lay of lays) for (const r of lay.rooms) if (!picked.has(r.name)) picked.set(r.name, lay);
  for (const lay of new Set(picked.values())) {
    const today = make(lay);
    ok(
      ["#cfd6d8", "#6a4a2e"].every((color) => make(repaint(lay, color)) === today),
      `${lay.kind} ${lay.name}: new paint does not change what is built`,
    );
  }
}

{
  const { venues } = JSON.parse(readFileSync(ROOT + "public/world/features.json", "utf8"));
  const { id, kind, name } = venues.find((v) => v.kind === "sauna");
  const lay = M.makeLayout({ id, kind, name, area: 200 });
  const { root, dispose } = M.buildInterior({ ...lay, props: [] });
  root.updateMatrixWorld(true);
  const solid = [];
  root.traverse((o) => o.name === "interior-solid" && solid.push(o));
  const ray = new THREE.Raycaster();
  const floorsAt = (x, z) => {
    ray.set(new THREE.Vector3(x, 0.05, z), new THREE.Vector3(0, -1, 0));
    const paints = ray
      .intersectObjects(solid, false)
      .filter((h) => Math.abs(h.point.y) < 5e-4 && h.face.normal.y > 0.99)
      .map(({ object, face }) => {
        const c = object.geometry.getAttribute("color");
        return [c.getX(face.a), c.getY(face.a), c.getZ(face.a)].map((v) => v.toFixed(3)).join();
      });
    return new Set(paints).size;
  };
  const yard = lay.rooms.find((r) => r.outdoor);
  const indoors = lay.rooms.filter((r) => !r.outdoor);
  const SEAM = 0.22 - 0.006;
  const seams = indoors.flatMap((r) => [0.31, 0.67].map((k) => [r.x0 + SEAM + 0.44, r.z0 + (r.z1 - r.z0) * k]));
  const doorway = lay.openings.filter((o) => o.axis === "z" && Math.abs(o.x - yard.x1) < 0.01).map((o) => [o.x - 0.06, o.z + 0.1]);
  ok(
    doorway.length === 1 && [...seams, ...doorway].every(([x, z]) => floorsAt(x, z) === 1),
    "no snow of the yard lies between the floor boards or in the doorway",
  );
  const snow = [];
  for (let x = yard.x0 - 14.9; x < yard.x1 + 15; x += 0.37)
    for (let z = yard.z0 - 14.9; z < yard.z1 + 15; z += 0.37)
      if (!indoors.some((r) => x > r.x0 - 0.13 && x < r.x1 + 0.13 && z > r.z0 - 0.13 && z < r.z1 + 0.13)) snow.push([x, z]);
  ok(snow.length > 1000 && snow.every(([x, z]) => floorsAt(x, z) === 1), "the yard's snow has no hole around the house");
  dispose();
}

process.exit(bad ? 1 : 0);
