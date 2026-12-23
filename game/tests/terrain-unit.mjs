import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { buildTerrain, DETAIL_R } from "./src/world/terrain.ts"; export * as THREE from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const { buildTerrain, DETAIL_R, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const n = 129,
  cell = 5;
const hf = { n, cell, half: ((n - 1) * cell) / 2, h: new Float32Array(n * n), normalAt: (_x, _z, v) => v.set(0, 1, 0) };

for (const step of [2, 4]) {
  const { mesh, detail } = buildTerrain(hf, new THREE.Texture(), step);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.lambert;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  mesh.material.onBeforeCompile(shader, null);
  const edge = (text, pattern) => DETAIL_R - Number(text.match(pattern)?.[1]);
  const sunk = edge(shader.vertexShader, /< uDetailR - ([\d.]+)\) transformed\.y -=/);
  const discarded = edge(shader.fragmentShader, /< uDetailR - ([\d.]+)\) discard;/);

  const pos = mesh.geometry.getAttribute("position"),
    index = mesh.geometry.index;
  let whole = 0,
    torn = 0;
  for (const [x, z] of [
    [0, 0],
    [3, -7],
    [-41, 18],
  ]) {
    const away = (i) => Math.max(Math.abs(pos.getX(i) - x), Math.abs(pos.getZ(i) - z));
    for (let t = 0; t < index.count; t += 3) {
      const corners = [0, 1, 2].map((k) => away(index.getX(t + k)));
      if (!corners.some((d) => d < sunk)) continue;
      if (corners.every((d) => d < discarded)) whole++;
      else torn++;
    }
  }
  ok(whole > 0 && torn === 0, `step ${step}: ground sinks only in triangles that the detail mesh covers whole (${whole} sunk, ${torn} torn)`);
  ok(
    detail.renderOrder > 0 && detail.renderOrder < mesh.renderOrder && mesh.renderOrder < 1000,
    `step ${step}: the detail mesh is drawn before the coarse ground, and both before the sky`,
  );
}

console.log(bad ? `${bad} FAILED` : "ALL PASS");
process.exit(bad ? 1 : 0);
