import { build } from "./helpers/build.mjs";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/world/lights.ts"; export * from "three";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

globalThis.document = {
  createElement: () => ({
    getContext: () => ({ fillRect() {}, createRadialGradient: () => ({ addColorStop() {} }) }),
  }),
};
const kept = [];
const pools = new M.GlowMap(2700, 4096);
pools.ownPower.add = (x) => kept.push(x);
pools.add(1, 0, 14, 0.8);
pools.add(2, 0, 17, 0.5, { ownPower: true });
pools.add(3, 0, 42, 0.8, { flood: true });
ok(kept.join() === "2,3", "in a power cut only floodlights and lamps with their own power keep their light on the snow");

const u = { uGlowMap: { value: null }, uGlowStrength: { value: 1 }, uFloodStrength: { value: 1 } };
const make = (opts) => {
  const m = new M.MeshLambertMaterial();
  M.applyGlow(m, u, 2000, opts);
  const shader = {
    uniforms: {},
    vertexShader: "#include <common>\n#include <project_vertex>",
    fragmentShader: "#include <common>\n#include <emissivemap_fragment>",
  };
  m.onBeforeCompile(shader);
  return { m, shader };
};

const a = make({ scale: 1.4, fade: 8 });
const b = make({ scale: 0.5 });
const c = make({ scale: 1.1, groundAttr: true });
ok(a.m.customProgramCacheKey() === b.m.customProgramCacheKey(), "scale and fade do not change the program key");
ok(a.m.customProgramCacheKey() !== c.m.customProgramCacheKey(), "ground attribute still changes the program key");
ok(a.shader.uniforms.uGlowScale.value === 1.4 && b.shader.uniforms.uGlowScale.value === 0.5, "each material keeps its own scale");
ok(a.shader.uniforms.uGlowFade.value === 8 && b.shader.uniforms.uGlowFade.value === 9, "fade defaults to 9 and is per material");
ok(a.shader.fragmentShader === b.shader.fragmentShader, "fragment source is identical across scale and fade");

process.exit(bad ? 1 : 0);
