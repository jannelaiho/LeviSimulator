import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import * as THREE from "three";

const out = await build({
  stdin: {
    contents: `
      export { animeAnimals } from "./src/art/anime/animals.ts";
      export { beastMaterial } from "./src/npc/beast/material.ts";
      export { YETI_COATS } from "./src/npc/beast/yeti.ts";
      export { HARE_COATS } from "./src/npc/beast/hare.ts";
      export { PTARMIGAN_COATS } from "./src/npc/beast/ptarmigan.ts";
      export { REINDEER_COATS } from "./src/npc/beast/coats.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  external: ["three"],
  format: "esm",
  platform: "node",
  write: false,
});
mkdirSync(new URL("../node_modules/.cache/", import.meta.url), { recursive: true });
const bundle = new URL("../node_modules/.cache/animeanimals-bundle.mjs", import.meta.url);
writeFileSync(bundle, out.outputFiles[0].text);
const { animeAnimals, beastMaterial, YETI_COATS, HARE_COATS, PTARMIGAN_COATS, REINDEER_COATS } = await import(bundle.href);

const lambert = () => ({ uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader });
const bones = { value: null };
const material = beastMaterial(bones, { value: 0 });
animeAnimals(material);
const shader = lambert();
material.onBeforeCompile(shader);

assert.equal(shader.uniforms.uBones, bones, "the animals still move with their bones");
const rule = shader.vertexShader.match(/vCoatSnow = back\.b > ([\d.]+) && back\.b > back\.r \? 1\.0 : 0\.0;/);
const snowy = ([back]) => back.b > Number(rule[1]) && back.b > back.r;
assert.ok(YETI_COATS.every(snowy), "the Yeti stays as white as the trees");
assert.ok(![...HARE_COATS, ...PTARMIGAN_COATS, ...REINDEER_COATS].some(snowy), "white fur is cream, not snow");
assert.match(shader.fragmentShader, /diffuseColor\.rgb \*= animeCoat\(\)/);
assert.doesNotMatch(shader.fragmentShader, /\*= furGrain/, "no fur speckle");
const cream = shader.fragmentShader
  .match(/WINTER_WHITE = vec3\( ([\d.]+), ([\d.]+), ([\d.]+) \)/)
  .slice(1)
  .map(Number);
assert.ok(Math.min(...cream) <= 0.46, "white coats stay below the white of snow in animeShade");
assert.match(shader.fragmentShader, /vCoatSnow > 0\.5 \? c : min\( c, WINTER_WHITE \)/);
assert.match(shader.fragmentShader, /normal = normalize\( normal \+ directionalLights/);
for (const v of ["vSlotsA", "vSlotsB", "vCoatShade", "vCoatRow", "vCoatSnow"])
  for (const glsl of [shader.vertexShader, shader.fragmentShader]) assert.equal(glsl.match(new RegExp(`varying \\w+ ${v};`, "g"))?.length, 1, v);

const other = new THREE.MeshLambertMaterial();
animeAnimals(other);
assert.throws(() => other.onBeforeCompile(lambert()), /animals' shader changed/);
console.log("anime animals ok");
