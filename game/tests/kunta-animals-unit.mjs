import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `import { drawAnimal } from "./src/art/kunta/animals.ts";`,
      `import * as THREE from "three";`,
      `import { beastMaterial } from "./src/npc/beast/material.ts";`,
      `const today = beastMaterial({ value: null }, { value: 0 });`,
      `const strip = beastMaterial({ value: null }, { value: 0 });`,
      `drawAnimal(strip);`,
      `export { THREE, drawAnimal, strip, today };`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {} }, location: { search: "", hash: "", href: "http://x/" } });
mkdirSync(new URL("../node_modules/.cache/", import.meta.url), { recursive: true });
const bundle = new URL("../node_modules/.cache/kunta-animals-bundle.mjs", import.meta.url);
writeFileSync(bundle, out.outputFiles[0].text);
const { THREE, drawAnimal, strip, today } = await import(bundle.href);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};
const compiled = (material) => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.lambert;
  const sh = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(sh, null);
  return sh;
};

const drawn = compiled(strip);
ok(drawn.uniforms.uBones && drawn.uniforms.uBeastGlow, "a drawn animal keeps its bones and its glow");
ok(drawn.fragmentShader.includes("diffuseColor.rgb *= stripCoat();"), "a drawn animal has flat patches and no fur grain");
ok(!compiled(today).fragmentShader.includes("stripCoat"), "today's animals are unchanged");
ok(today.customProgramCacheKey() !== strip.customProgramCacheKey(), "the two never share a shader");

const changed = new THREE.MeshLambertMaterial();
drawAnimal(changed);
let refused = false;
try {
  compiled(changed);
} catch {
  refused = true;
}
ok(refused, "a changed animal shader is reported, not drawn wrong");

console.log(bad ? `kunta animals: ${bad} failed` : "kunta animals: ok");
process.exit(bad ? 1 : 0);
