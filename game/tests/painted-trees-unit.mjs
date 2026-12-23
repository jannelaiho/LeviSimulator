import { readFile } from "node:fs/promises";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const root = new URL("..", import.meta.url).pathname;

async function load(style) {
  const start = style ? `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/${style}/index.ts"; useArtStyle(style);` : "";
  const out = await buildArt({
    contents: `import "./use-style"; import * as THREE from "three"; import { artMaterial, artModel, artValue } from "./src/art/hooks.ts"; import { quality } from "./src/render/quality.ts";
        import { highDetailMaterial } from "./src/world/buildingMaterial.ts"; import { applyTimberGlass } from "./src/world/timberGlass.ts"; import { applyRoofSnow } from "./src/world/roofSnow.ts"; import { applyGlow } from "./src/world/lights.ts";
        import plants from "./src/world/groundPlants.feature.ts"; import { cardAlpha } from "./src/art/painted/spruce.ts";
        export { THREE, artMaterial, artModel, artValue, quality, highDetailMaterial, applyTimberGlass, applyRoofSnow, applyGlow, plants, cardAlpha };`,
    define: { "import.meta.env": "{}" },
    platform: "neutral",
    mainFields: ["module", "main"],
    plugins: [
      {
        name: "use-style",
        setup(b) {
          b.onResolve({ filter: /^\.\/use-style$/ }, () => ({ path: "use-style", namespace: "test" }));
          b.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: start, resolveDir: root }));
        },
      },
    ],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const today = await load(null);
const painted = await load("painted");
const T = painted.THREE;
const tris = (g) => g.getAttribute("position").count / 3;
const tree = painted.artModel("tree");

// what the game's own pines and birches cost today: the lighter of the two near models, and the middle one
for (const [type, name, near, middle] of [
  [2, "pine", 208, 36],
  [3, "birch", 256, 11],
]) {
  const [a, b, c] = [tree(type, 0), tree(type, 1), tree(type, 2)];
  ok(tris(a) <= near && tris(c) <= near && tris(b) <= middle, `a painted ${name} costs no more than today's: ${tris(a)}, ${tris(c)}, ${tris(b)}`);
  for (const g of [a, b, c]) {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    const sound = [...g.getAttribute("position").array, ...g.getAttribute("normal").array, ...g.getAttribute("color").array].every(Number.isFinite);
    ok(
      sound && min.y > -0.01 && max.y > 0.9 && max.y < 1.06 && Math.max(-min.x, max.x, -min.z, max.z) < 0.33,
      `the ${name} is one unit tall and stands on the ground`,
    );
  }
}
for (const [type, name, most] of [
  [0, "spruce", 6500],
  [1, "snow-loaded spruce", 6000],
  [2, "pine", 8500],
]) {
  const g = painted.artModel("closeTree")(type);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const sound = [...g.getAttribute("position").array, ...g.getAttribute("normal").array, ...g.getAttribute("color").array].every(Number.isFinite);
  ok(sound && !g.index && min.y > -0.2 && max.y > 0.95 && max.y < 1.06, `the ${name} beside the player is sound and about as tall as the near one`);
  ok(tris(g) > 2000 && tris(g) <= most, `it stays within its budget: ${tris(g)} of ${most} triangles`);
}
ok(painted.artModel("closeTree")(3) === null && !today.artModel("closeTree"), "birches and the game without a style have no finer model");
const trees = await readFile(new URL("../src/world/trees.ts", import.meta.url), "utf8");
ok(painted.cardAlpha(trees).includes("vColor = vec4(vec3(instanceColor.r), 1.0);"), "far trees keep a solid alpha");

const detail = new T.Texture();
const compile = (m, material) => {
  const { vertexShader, fragmentShader } = m.THREE.ShaderLib.lambert;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader);
  return shader.fragmentShader;
};
const village = (m, slot) => {
  const material = new m.THREE.MeshLambertMaterial();
  m.applyGlow(material, {}, 100, { groundAttr: slot !== "roofs" });
  if (slot === "roofs") m.applyRoofSnow(material, detail);
  else m.applyTimberGlass(material, detail, new m.THREE.Color(), slot === "logs");
  m.artMaterial(slot, material);
  return material;
};
for (const tier of ["low", "high"]) {
  for (const m of [today, painted]) m.quality.set(tier);
  for (const slot of ["walls", "logs", "roofs"]) {
    const f = compile(painted, village(painted, slot));
    ok(
      f.includes("paintLay(vGWPos") && !compile(today, village(today, slot)).includes("paintLay"),
      `${slot} are laid on in coats on ${tier}, only in this style`,
    );
    if (slot !== "roofs" && tier === "high")
      ok(f.includes("float reflection = 0.0 * glass") && f.includes("1.0 + 0.0 * ("), `${slot}: no mirror and no wood grain`);
  }
}
for (const m of [today, painted]) m.quality.set("low");
const plainGlow = new T.MeshLambertMaterial();
painted.applyGlow(plainGlow, {}, 100, { groundAttr: false });
const keys = [plainGlow, ...["walls", "logs", "roofs"].map((slot) => village(painted, slot))].map((m) => m.customProgramCacheKey());
ok(new Set(keys).size === 4, "walls, logs and roofs never share a compiled shader with each other or with plain trim");
const wall = village(painted, "walls");
const keyLow = wall.customProgramCacheKey();
painted.quality.set("high");
const after = compile(painted, wall);
ok(
  after.includes("paintLay") && after.includes("uWindowHorizon * tint") && wall.customProgramCacheKey() !== keyLow,
  "walls stay painted when the graphics setting changes",
);

const roadSource = await readFile(new URL("../src/world/roads.ts", import.meta.url), "utf8");
const streetSource = await readFile(new URL("../src/world/streets.ts", import.meta.url), "utf8");
const road = new T.MeshLambertMaterial();
road.onBeforeCompile = (sh) => {
  sh.fragmentShader = sh.fragmentShader.replace(
    "#include <normal_fragment_maps>",
    streetSource.match(/float sh = clamp\(.*/)[0] + roadSource.match(/normal = normalize\(normal \+ mat3\(viewMatrix\) \* vec3\(perp.*/)[0],
  );
};
painted.artMaterial("roads", road);
const roadShader = compile(painted, road);
ok(
  roadShader.includes("float along = nz(") && roadShader.includes("* gro * 0.0") && roadShader.includes("float sh = 0.0 * clamp("),
  "roads are laid in long strokes, without tyre grooves or a wet sheen",
);
ok(
  ["float ax = ", "float u = vR.x, v = vR.y", "vec2 wp = "].every((s) => roadSource.includes(s)),
  "the road shader still names what the strokes follow",
);

const snow = { color: new T.Color("#eef3fa"), shade: new T.Color("#d5deea"), depth: null };
const laid = painted.artValue("roofSnow", snow);
ok(
  laid.color.r >= laid.color.b && laid.shade.b > laid.shade.r && laid.depth === null && today.artValue("roofSnow", snow) === snow,
  "roof snow is a warm white with blue-grey shade",
);

const mount = (m) => {
  const scene = new m.THREE.Scene();
  const frames = [];
  const world = {
    stats: { square: [-40, 0] },
    features: { lakes: [] },
    heightAt: () => 5,
    isOnRoad: (x) => x > 0,
    roadDeckAt: (_x, z) => (z > 20 ? 0.075 : 0),
    isOnPath: () => false,
    pisteAt: () => null,
    placement: { obstacleNear: () => false, nearBuilding: () => false },
  };
  const camera = { position: new m.THREE.Vector3() };
  m.plants.mount({ scene, world, camera, onFrame: (_phase, fn) => frames.push(fn), onDispose() {} });
  return { scene, frames, camera };
};
const bare = mount(today);
ok(!bare.scene.children.length && !bare.frames.length, "without a style nothing is planted and nothing runs per frame");
const field = mount(painted);
field.frames[0]({ dt: 0.016, paused: false });
const grass = field.scene.children[0];
const at = new T.Matrix4();
let onRoad = 0,
  onLaid = 0;
for (let i = 0; i < grass.count; i++) {
  grass.getMatrixAt(i, at);
  if (at.elements[12] > 0 || at.elements[13] !== 5) onRoad++;
  if (at.elements[14] > 20 || Math.hypot(at.elements[12] + 40, at.elements[14]) < 26) onLaid++;
}
ok(grass.count > 5 && onRoad === 0, `dry grass stands on open snow and never on a road (${grass.count} tufts of ${tris(grass.geometry)} triangles)`);
ok(onLaid === 0, "no grass on parking bays, ski tracks or the square");
const version = grass.instanceMatrix.version;
field.camera.position.set(1, 0, 1);
field.frames[0]({ dt: 0.5, paused: false });
ok(grass.instanceMatrix.version === version, "a short step plants nothing anew");
const blade = { uniforms: {}, ...T.ShaderLib.lambert };
grass.material.onBeforeCompile(blade);
ok(blade.uniforms.uWind.value.z > 0.5 && blade.vertexShader.includes("float gust"), "the wind moves the grass");

process.exit(bad ? 1 : 0);
