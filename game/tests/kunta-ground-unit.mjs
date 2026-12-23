import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({
  contents: [
    `export * as THREE from "three";`,
    `export { groundMaterials } from "./src/art/kunta/ground.ts";`,
    `export { stripTree } from "./src/art/kunta/trees.ts";`,
    `export { default as kunta } from "./src/art/kunta/index.ts";`,
  ].join("\n"),
});
const { THREE, groundMaterials, kunta, stripTree } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};
const source = (file) => readFileSync(`src/${file}`, "utf8");

const compile = (slot, patch = () => {}) => {
  const m = new THREE.MeshLambertMaterial();
  let ranToday = false;
  m.onBeforeCompile = (sh) => {
    ranToday = true;
    patch(sh);
  };
  m.customProgramCacheKey = () => "today";
  kunta.materials[slot](m);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.lambert;
  const sh = { uniforms: {}, vertexShader, fragmentShader };
  m.onBeforeCompile(sh, null);
  ok(ranToday, `${slot}: today's shader patch still runs`);
  ok(m.customProgramCacheKey() !== "today", `${slot}: has its own program`);
  ok("KUNTA_GROUND" in m.defines, `${slot}: is marked as ground, so that it draws its own lines`);
  return sh;
};

const markerLine = source("world/pistes.ts").match(/vMarkerHeight = .*;/)[0];
const shaders = {
  ground: compile("ground", (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", kunta.shaders.snow("") + kunta.shaders.snowGlow(""));
  }),
  roads: compile("roads"),
  paving: compile("paving"),
  skiTrails: compile("skiTrails"),
  snowPiles: compile("snowPiles"),
  pisteMarkers: compile("pisteMarkers", (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n${markerLine}`);
  }),
};
{
  const m = new THREE.MeshLambertMaterial();
  kunta.materials.scenery(m);
  ok("KUNTA_SCENERY" in m.defines, "scenery: a snow heap under a lamp is told that the light is not its own");
}
for (const [slot, sh] of Object.entries(shaders))
  for (const name of ["vec3 kuntaBase", "float kuntaDash"]) ok(sh.fragmentShader.split(name).length === 2, `${slot}: hands the strip one "${name}"`);
ok(/transformed\.xz \*= max\(/.test(shaders.pisteMarkers.vertexShader), "run markers never get too thin to see");
for (const slot of ["roads", "paving", "skiTrails"])
  ok(!shaders[slot].fragmentShader.includes("#include <map_fragment>"), `${slot}: the ink takes the place of today's surface`);

for (const [slot, list] of [
  ["roads", ["vec2 wp", "perp = ", "gro = "]],
  ["ground", ["vec2 wp", "vec2 suv"]],
])
  for (const local of list) ok(shaders[slot].fragmentShader.includes(local), `${slot}: later chunks of the game's shader still find "${local}"`);

const names = (text) => new Set(text.match(/\b[uv][A-Z]\w*/g));
const drift = (slot, text, ...files) => {
  const known = names(files.map(source).join());
  const lost = [...names(text)].filter((n) => !known.has(n));
  ok(names(text).size > 2 && !lost.length, `${slot}: ${files} no longer has ${lost.join(", ")}`);
};
ok(shaders.ground.uniforms.uRunMap && shaders.ground.uniforms.uHillMap, "ground: knows the runs and the fall of the fell");
drift("ground", shaders.ground.fragmentShader, "world/terrain.ts", "art/slopeMap.ts");
drift("roads", shaders.roads.fragmentShader, "world/roads.ts", "world/streets.ts");
drift("skiTrails", shaders.skiTrails.fragmentShader, "world/xcTracks.ts");

const tracks = { fragmentShader: "" };
groundMaterials.tracks(tracks);
const varyings = (text) => [...text.matchAll(/^varying (\w+ \w+);/gm)].map((v) => v[1]);
const sent = varyings(source("fx/tracks.ts"));
ok(
  varyings(tracks.fragmentShader).length === 4 && varyings(tracks.fragmentShader).every((v) => sent.includes(v)),
  "tracks: today's vertex shader sends all the pen reads",
);

let refused = false;
const strange = { onBeforeCompile() {}, customProgramCacheKey: () => "" };
groundMaterials.roads(strange);
try {
  strange.onBeforeCompile({ vertexShader: "", fragmentShader: "" }, null);
} catch {
  refused = true;
}
ok(refused, "a changed road shader is reported, not drawn wrong");

for (const type of [0, 1, 2, 3]) {
  const [near, far, middle] = [0, 1, 2].map((lod) => stripTree(type, lod));
  const corners = (g) => g.getAttribute("position").count;
  ok(corners(far) < corners(middle) && corners(middle) < corners(near), `tree ${type}: fewer triangles with every step away`);
  for (const g of [near, middle, far]) {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    ok(min.y > -0.01 && max.y > 0.9 && max.y < 1.05, `tree ${type}: is one unit tall, not ${min.y} to ${max.y}`);
  }
}

console.log(bad ? `kunta ground: ${bad} failed` : "kunta ground: ok");
process.exit(bad ? 1 : 0);
