import assert from "node:assert/strict";
import { lateShaders, watchShaders } from "./e2e/helpers/shaderWatch.mjs";

const scene = { type: "Scene", name: "", parent: null };
const spray = { type: "Points", name: "ski-spray", parent: scene };
const programs = [{ type: "old" }];
const renderer = {
  info: { programs },
  known: new Set(),
  renderBufferDirect(_camera, _scene, _geometry, material) {
    assert.equal(this, renderer, "three.js finds its renderer");
    if (this.known.has(material)) return;
    this.known.add(material);
    programs.push({ type: material.type });
  },
};
globalThis.window = { __levi: { renderer } };
watchShaders();
const built = window.__shadersBuilt;
const snow = { type: "ShaderMaterial", name: "snow" };
const depth = { type: "MeshDepthMaterial", name: "" };

renderer.renderBufferDirect(null, scene, null, snow, spray, null);
renderer.renderBufferDirect(null, scene, null, snow, spray, null);
renderer.renderBufferDirect(null, null, null, depth, spray, null);
programs.push({ type: "SpriteMaterial" });

assert.deepEqual(built, [
  { material: "ShaderMaterial snow", thing: "Scene/ski-spray" },
  { material: "MeshDepthMaterial", thing: "Scene/ski-spray", shadow: true },
  { material: "SpriteMaterial", ahead: true },
]);
assert.equal(programs.length, 4, "three.js still gets its list");
assert.deepEqual(lateShaders(built), [built[0]], "a shadow and a shader built ahead are no fault");

console.log("shaderwatch-unit: OK");
