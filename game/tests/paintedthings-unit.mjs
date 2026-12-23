import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";
import * as THREE from "three";

const out = await buildArt({
  contents: `
      export * from "./src/art/painted/vehicles.ts";
      export { drawAnimal } from "./src/art/painted/animals.ts";
      export { beastMaterial } from "./src/npc/beast/material.ts";
      export { paintMaterial } from "./src/drive/vehicleLook.ts";`,
  external: ["three"],
});
mkdirSync(new URL("../node_modules/.cache/", import.meta.url), { recursive: true });
const bundle = new URL("../node_modules/.cache/paintedthings-bundle.mjs", import.meta.url);
writeFileSync(bundle, out.outputFiles[0].text);
globalThis.document ??= { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }) }) };
const m = await import(bundle.href);

const compile = (material, lib) => {
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader };
  material.onBeforeCompile(sh);
  return sh;
};
const count = (glsl, part) => glsl.split(part).length - 1;
const ALIVE = "gl_FragColor.a = 0.50;";

for (const [material, lib] of [
  [new THREE.MeshLambertMaterial(), "lambert"],
  [new THREE.MeshPhongMaterial(), "phong"],
  [new THREE.MeshStandardMaterial({ metalness: 0.8 }), "physical"],
  [m.paintMaterial("#b02a2a"), "lambert"],
]) {
  m.drawThing(material);
  const sh = compile(material, lib);
  assert.ok(sh.fragmentShader.includes(ALIVE), `${lib}: the brush draws a line round it`);
  assert.ok(sh.fragmentShader.includes("* key * lit;"), `${lib}: one colour in the light and one in the shade`);
  assert.equal(count(sh.vertexShader, "attribute float dirt;"), 1, `${lib}: the salt line replaces today's dirt`);
  assert.equal(count(sh.fragmentShader, "varying float vDirt;"), 1);
  if (lib !== "physical") assert.ok(!sh.fragmentShader.includes("#include <envmap_fragment>"), `${lib}: no reflections`);
  assert.equal(material.metalness ?? 0, 0);
  assert.ok(!("PAINTED_SNOWLIT" in material.defines), `${lib}: a car keeps the light of the parked one beside it`);
}

const own = new THREE.MeshLambertMaterial();
own.onBeforeCompile = (sh) => {
  sh.fragmentShader = `// kept\n${sh.fragmentShader}`;
};
own.customProgramCacheKey = () => "own";
m.drawThing(own);
const kept = compile(own, "lambert");
assert.ok(kept.fragmentShader.startsWith("// kept") && kept.fragmentShader.includes(ALIVE), "a material with its own shader keeps it and gets the line");
assert.equal(own.customProgramCacheKey(), "painted:own");

const show = new THREE.PointsMaterial({ transparent: true, vertexColors: true });
m.paintSpark(show);
assert.match(compile(show, "points").fragmentShader, /gl_PointCoord[\s\S]*#include <opaque_fragment>/, "the lights of the drone show are round, not square");
const flame = new THREE.MeshBasicMaterial({ transparent: true });
m.paintSpark(flame);
assert.ok(!compile(flame, "basic").fragmentShader.includes("gl_PointCoord"), "a flame made of a mesh keeps its shape");

const lamp = new THREE.MeshBasicMaterial();
m.drawThing(lamp);
assert.equal(lamp.onBeforeCompile, THREE.Material.prototype.onBeforeCompile, "lamps stay as they are");

const veil = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.8 });
m.drawThing(veil);
assert.ok(!compile(veil, "lambert").fragmentShader.includes(ALIVE), "a see-through thing keeps its own opacity");

const glass = new THREE.MeshPhongMaterial({ transparent: true });
const bubble = new THREE.MeshLambertMaterial({ transparent: true });
const beam = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending });
const halo = new THREE.PointsMaterial({ size: 1, transparent: true, blending: THREE.AdditiveBlending });
m.drawGlass(glass);
m.drawBubble(bubble);
m.paintLampPool(beam);
m.paintLampPool(halo);
for (const material of [glass, bubble, beam, halo]) {
  assert.equal(material.blending, THREE.CustomBlending);
  assert.deepEqual([material.blendSrcAlpha, material.blendDstAlpha], [THREE.ZeroFactor, THREE.OneFactor], "see-through things leave the brush's mark alone");
}
assert.deepEqual([glass.blendDst, beam.blendDst], [THREE.OneMinusSrcAlphaFactor, THREE.OneFactor], "glass covers and light adds");
assert.ok(bubble.forceSinglePass, "in two passes the shader cannot tell the inside of a hood from the outside");
assert.ok(halo.size < 1, "halos in the air are small");
const keys = [glass, bubble].map((g) => g.customProgramCacheKey());
assert.notEqual(keys[0], keys[1]);
for (const [material, lib] of [
  [glass, "phong"],
  [bubble, "lambert"],
])
  assert.match(compile(material, lib).fragmentShader, /vec4 glass = pane\(/);

const part = (role) => {
  const geometry = new THREE.BoxGeometry(1, 0.5, 0.01).translate(0, 2, 0);
  const n = geometry.getAttribute("position").count;
  geometry.setAttribute(
    "color",
    new THREE.BufferAttribute(
      new Float32Array(n * 3).map((_, i) => i % 7),
      3,
    ),
  );
  geometry.setAttribute("dirt", new THREE.BufferAttribute(new Float32Array(n).fill(0.3), 1));
  return m.vehiclePart({ geometry, role, color: new THREE.Color(0.2, 0.4, 0.6) }).geometry;
};
const paint = part("paint");
assert.ok(
  [...paint.getAttribute("color").array].every((v, i) => Math.abs(v - [0.2, 0.4, 0.6][i % 3]) < 1e-6),
  "a part has one colour",
);
assert.ok(
  [...paint.getAttribute("dirt").array].every((v) => Math.abs(v - 0.3) < 1e-6),
  "paint keeps its dirt",
);
const pane = part("tint").getAttribute("dirt").array;
assert.deepEqual([Math.min(...pane), Math.max(...pane)], [-2, -1], "a window knows its sill and its top");

const parked = (role) => m.parkedPart({ geo: new THREE.BoxGeometry(1, 0.5, 2), color: new THREE.Color(0.1, 0.1, 0.1), role });
assert.equal(parked("trim").vertexColors, undefined, "only windows change on a parked car");
const shade = parked("glass").geo.getAttribute("color").array;
assert.ok(Math.max(...shade) > 3 * Math.min(...shade), "a parked car's windows go from dark to sky");

const beast = m.beastMaterial({ value: null }, { value: 0 });
m.drawAnimal(beast);
const coat = compile(beast, "lambert");
assert.ok(coat.fragmentShader.includes(ALIVE) && coat.fragmentShader.includes("diffuseColor.rgb *= paintedCoat();"), "animals are drawn with flat coats");
assert.ok(!coat.fragmentShader.includes("*= furGrain"), "no fur speckle");
assert.equal(beast.customProgramCacheKey(), "beast");
for (const v of ["vCoatFrom", "vCoatTo", "vCoatAt", "vRest", "vTrunk"])
  for (const glsl of [coat.vertexShader, coat.fragmentShader]) assert.equal(glsl.match(new RegExp(`varying \\w+ ${v};`, "g"))?.length, 1, v);

console.log("painted vehicles and animals: ok");
