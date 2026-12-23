import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { CloseTrees } from "./src/world/closeTrees.ts"; export * as THREE from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { CloseTrees, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const forest = (spots) => {
  const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial(), spots.length);
  spots.forEach(([x, z], i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().setPosition(x, 5, z));
    mesh.setColorAt(i, new THREE.Color(i / 1000, 0, 0));
  });
  return mesh;
};
const setUp = () => {
  const group = new THREE.Group();
  const model = new THREE.BufferGeometry();
  return { group, close: new CloseTrees([model, model, model, null], new THREE.MeshLambertMaterial(), group) };
};
const look = (close, x, z, meshes) => {
  if (!close.stale(x, z, true)) return false;
  close.clear(x, z);
  for (const [mesh, type] of meshes) close.add(mesh, type);
  close.place();
  return true;
};
const drawn = (group) =>
  group.children.flatMap((m) => Array.from({ length: m.count }, (_, i) => [m.instanceMatrix.array[i * 16 + 12], m.instanceMatrix.array[i * 16 + 14]]));
/** What the shader leaves out of the near level, in its single precision. */
const missing = (close, spots) => {
  const { x, y, z } = close.hole.value;
  const f = Math.fround;
  return spots.filter(([a, b]) => f(Math.hypot(f(f(a) - f(x)), f(f(b) - f(y)))) < f(z));
};
const same = (a, b) => {
  const key = (l) => JSON.stringify(l.map(([x, z]) => [Math.fround(x), Math.fround(z)]).sort((p, q) => p[0] - q[0] || p[1] - q[1]));
  return key(a) === key(b);
};

let seed = 7;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
for (const [n, wide, name] of [
  [12, 60, "thin"],
  [400, 100, "thick"],
  [3000, 60, "packed"],
]) {
  const { group, close } = setUp();
  const spots = Array.from({ length: n }, () => [1800 + (random() - 0.5) * wide, -820 + (random() - 0.5) * wide]);
  const mesh = forest(spots);
  let matches = true,
    most = 0;
  for (let step = 0; step < 40; step++) {
    look(close, 1790 + step * 0.7, -825 + step * 0.3, [[mesh, 0]]);
    const fine = drawn(group);
    most = Math.max(most, fine.length);
    if (!same(fine, missing(close, spots))) matches = false;
  }
  ok(matches && most > 0 && most <= 24, `in a ${name} forest every tree the near level leaves out has its finer model, and no other (${most} at most)`);
}

{
  const { group, close } = setUp();
  const ring = Array.from({ length: 40 }, (_, i) => [Math.cos(i) * 10, Math.sin(i) * 10]);
  look(close, 0, 0, [[forest(ring), 0]]);
  ok(same(drawn(group), missing(close, ring)), "trees at one and the same distance are taken all or none");
}
{
  const { group, close } = setUp();
  look(close, 0, 0, [
    [forest([[3, 0]]), 0],
    [forest([[0, 4]]), 2],
    [forest([[2, 2]]), 3],
  ]);
  ok(group.children.length === 3 && group.children[0].count === 1 && group.children[2].count === 1, "each kind has its own mesh, and a birch stays as it is");
  ok(!close.stale(0.5, 0.5, true) && close.stale(1.2, 0, true), "the trees are looked up again after a metre");
  ok(!close.stale(0, 0, false) && drawn(group).length === 0 && close.hole.value.z < 0, "on low graphics there is no hole and nothing finer");
  ok(close.stale(0, 0, true), "and they come back with the setting");
}
{
  const { close } = setUp();
  const lambert = () => ({ uniforms: {}, ...THREE.ShaderLib.lambert });
  const [near, fine] = [false, true].map((grows) => {
    const m = new THREE.MeshLambertMaterial();
    m.customProgramCacheKey = () => "tree";
    close.dissolve(m, grows);
    const shader = lambert();
    m.onBeforeCompile(shader);
    return { key: m.customProgramCacheKey(), shader };
  });
  ok(near.key !== fine.key && near.key !== "tree", "the two halves of the change never share a program");
  ok(
    [near, fine].every((m) => m.shader.uniforms.uHole === close.hole && m.shader.vertexShader.includes("gl_VertexID / 3")),
    "both follow the same hole, triangle by triangle",
  );
}

process.exit(bad ? 1 : 0);
