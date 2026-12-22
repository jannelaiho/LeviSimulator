import assert from "node:assert/strict";
import * as THREE from "three";
import { animeGlass, animeLampPools, animeLayHeadlights, animeParkedPart, animeProps, animeThings, animeVehiclePart } from "../src/art/anime/vehicles.ts";

const compile = (m, lib) => {
  const sh = { vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader };
  m.onBeforeCompile(sh);
  return sh;
};

for (const [m, lib] of [
  [new THREE.MeshLambertMaterial(), "lambert"],
  [new THREE.MeshPhongMaterial(), "phong"],
]) {
  animeThings(m);
  const sh = compile(m, lib);
  assert.match(sh.vertexShader, /vDirt = dirt;/);
  assert.match(sh.fragmentShader, /outgoingLight = animePane\(\)/);
  assert.doesNotMatch(sh.fragmentShader, /envmap_fragment/, "no reflections on bodywork");
}
const own = new THREE.MeshLambertMaterial();
const hook = () => {};
own.onBeforeCompile = hook;
animeThings(own);
assert.equal(own.onBeforeCompile, hook, "a material with its own shader keeps it");

for (const [m, lib] of [
  [new THREE.MeshPhongMaterial({ transparent: true }), "phong"],
  [new THREE.MeshStandardMaterial(), "physical"],
]) {
  animeGlass(m);
  assert.match(compile(m, lib).fragmentShader, /outgoingLight = animePane\(\)/);
  assert.throws(() => m.onBeforeCompile({ vertexShader: "", fragmentShader: "" }), /not found/);
}
for (const [m, lib] of [
  [new THREE.MeshBasicMaterial(), "basic"],
  [new THREE.PointsMaterial(), "points"],
]) {
  animeLampPools(m);
  assert.match(compile(m, lib).fragmentShader, /diffuseColor \*= animeFlatPool/);
}

const part = (role) => {
  const geometry = new THREE.BoxGeometry();
  const n = geometry.getAttribute("position").count;
  geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.5), 3));
  geometry.setAttribute("dirt", new THREE.BufferAttribute(new Float32Array(n).fill(0.5), 1));
  return animeVehiclePart({ geometry, role, color: new THREE.Color(1, 0, 0) }).geometry;
};
assert.deepEqual([...part("paint").getAttribute("color").array.slice(0, 6)], [1, 0, 0, 1, 0, 0]);
assert.equal(part("paint").getAttribute("dirt").getX(0), 0.5);
assert.equal(part("tint").getAttribute("dirt").getX(0), -1);

const parked = (role) => animeParkedPart({ geo: new THREE.BoxGeometry(0.1, 0.5, 2), color: new THREE.Color(0.2, 0.2, 0.2), role });
assert.equal(parked("trim").vertexColors, undefined, "only windows change");
const pane = parked("glass");
const code = pane.geo.getAttribute("color");
assert.ok(pane.vertexColors && pane.geo.index === null);
for (let i = 0; i < code.count; i++) {
  assert.deepEqual([code.getX(i), code.getY(i)], [1, 0]);
  assert.ok(Math.abs(code.getZ(i) - 0.5) < 0.3, "clear of the red and blue that props.ts swaps for the car's paint");
}
const props = new THREE.MeshLambertMaterial();
let glow = 0;
props.onBeforeCompile = () => glow++;
animeProps(props);
assert.match(compile(props, "lambert").fragmentShader, /animeStrokes\( \( vColor\.b/);
assert.equal(glow, 1, "the lamp glow already on the material still runs");

const root = new THREE.Group();
root.position.set(40, 6, -25);
root.rotation.set(0.12, 0.8, -0.05, "YXZ");
const beam = new THREE.Mesh(new THREE.PlaneGeometry(5, 18).rotateX(-Math.PI / 2).translate(0, 0.25, -11));
root.add(beam);
const heightAt = (x, z) => 5 + 0.1 * x - 0.08 * z;
for (let k = 0; k < 30; k++) animeLayHeadlights(beam, { heightAt });
const at = beam.geometry.getAttribute("position");
beam.geometry.computeBoundingBox();
assert.ok(at.count > 4 && beam.geometry.boundingBox.min.z === -20 && beam.geometry.boundingBox.max.z === -2);
const v = new THREE.Vector3();
for (let i = 0; i < at.count; i++) {
  v.fromBufferAttribute(at, i).applyMatrix4(beam.matrixWorld);
  assert.ok(Math.abs(v.y - heightAt(v.x, v.z) - 0.12) < 0.02, `vertex ${i} is off the ground`);
}

const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(5, 18).rotateX(-Math.PI / 2).translate(0, 0.2, -11), new THREE.MeshBasicMaterial(), 4);
animeLampPools(pools.material);
pools.frustumCulled = false;
pools.count = 0;
animeLayHeadlights(pools, { heightAt });
assert.equal(pools.material.defines.LAID_POOLS, 1);
assert.match(compile(pools.material, "basic").vertexShader, /transformed\.y = lay\[ row/);
const crest = (x, z) => 6 - 0.002 * ((x - 40) ** 2 + (z + 25) ** 2);
pools.count = 2;
pools.setMatrixAt(0, root.matrixWorld);
pools.setMatrixAt(
  1,
  new THREE.Matrix4()
    .makeRotationY(2)
    .scale(new THREE.Vector3(1.6, 1, 1.3))
    .setPosition(52, 5.5, -20),
);
const laid = pools.geometry;
for (let k = 0; k < 3; k++) animeLayHeadlights(pools, { heightAt: crest });
assert.equal(pools.geometry, laid, "the mesh is prepared once");
const spots = laid.getAttribute("position");
assert.equal(spots.count, 21);
const place = new THREE.Matrix4();
for (let k = 0; k < 2; k++)
  for (let i = 0; i < 21; i++) {
    pools.getMatrixAt(k, place);
    v.set(spots.getX(i), laid.getAttribute(`lay${Math.floor(i / 3)}`).array[k * 3 + (i % 3)], spots.getZ(i)).applyMatrix4(place);
    assert.ok(Math.abs(v.y - crest(v.x, v.z) - 0.12) < 0.05, `pool ${k}, vertex ${i} is off the ground`);
  }
console.log("anime vehicles ok");
