import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({
  contents: `
      export { flameMaterial, flameMesh, flameQuad, tickFlames } from "./src/world/flame.ts";
      export { weather } from "./src/art/painted/weather.ts";
      export { inTheAir } from "./src/art/kunta/air.ts";
      export { Proto } from "./src/world/mesh.ts";
      export { weather as wind } from "./src/render/weather.ts";
      export { prefs, setPrefs } from "./src/ui/prefs.ts";`,
  external: ["three"],
});
mkdirSync(new URL("../node_modules/.cache/", import.meta.url), { recursive: true });
const bundle = new URL("../node_modules/.cache/flame-bundle.mjs", import.meta.url);
writeFileSync(bundle, out.outputFiles[0].text);
const m = await import(bundle.href);

const flame = m.flameMaterial();
assert.equal(m.flameMaterial(), flame, "every fire burns with one material");
const compiled = () => {
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
  flame.onBeforeCompile(sh);
  return sh;
};
const plain = compiled();
assert.ok(plain.vertexShader.includes("vec4 mvPosition = viewMatrix"), "the quad turns to the camera");
assert.ok(plain.fragmentShader.includes("float heat ="));
assert.ok(plain.vertexShader.includes("vFlameLean = aExtra.w < 0.0 ? 0.0"), "a fire with a seed below 0 stands still in the wind");
const plainKey = flame.customProgramCacheKey();

const keys = new Set([plainKey]);
for (const [name, style] of [
  ["painted", m.weather],
  ["comic strip", m.inTheAir],
]) {
  delete flame.userData.flame;
  style.flames(flame);
  assert.ok(compiled().fragmentShader.includes(flame.userData.flame.code), `${name}: draws its own flame`);
  assert.ok(flame.userData.flame.beat <= 12, `${name}: redrawn as calmly as a drawn film`);
  keys.add(flame.customProgramCacheKey());
}
assert.equal(keys.size, 3, "each look compiles a shader of its own");

const quad = new m.Proto([{ geo: m.flameQuad(0.3, 0.6), color: new THREE.Color("#fff"), vertexColors: true }]);
assert.equal(quad.triangles, 2);
for (let i = 0; i < 4; i++) {
  const [x, y] = quad.pos.slice(i * 3);
  const [across, up, tall] = quad.col.slice(i * 3);
  assert.equal(Math.sign(x), across ? 1 : -1, "the shader finds left and right by the corner's own numbers");
  assert.equal(y > 0.01, up === 1);
  assert.ok(Math.abs(tall * 10 - 2) < 1e-5, "and how tall the flame is for its width");
}
const mesh = m.flameMesh(0.2, 0.5, 0.7);
assert.equal(mesh.geometry.getAttribute("aExtra").getW(3), Math.fround(0.7));
assert.equal(mesh.geometry.getAttribute("color").itemSize, 4, "as in merged meshes, or every fire would swap the shader of the next");

const { uFlameTime, uFlameWind } = plain.uniforms;
m.tickFlames(1);
assert.equal(uFlameTime.value, 1);
m.wind.windX = 6;
for (let i = 0; i < 300; i++) m.tickFlames(0.1);
assert.ok(Math.abs(uFlameWind.value.x - 6) < 0.01, "flames lean with the same wind as the smoke");
m.setPrefs({ calm: "on" });
const before = uFlameTime.value;
m.tickFlames(1);
assert.ok(uFlameTime.value - before < 0.5, "calmer motion slows the fire");
for (let i = 0; i < 4000; i++) m.tickFlames(5);
assert.ok(uFlameTime.value < 3600, "a long session keeps the noise fine");
console.log("PASS flame-unit");
