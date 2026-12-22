import fs from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * as THREE from "three"; export { groundMaterials, groundShaders } from "./src/art/manga/ground.ts"; export { default as manga } from "./src/art/manga/index.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  loader: { ".css": "text" },
  write: false,
  logLevel: "silent",
});
const { THREE, groundMaterials, groundShaders, manga } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const compile = (slot, patch = () => {}) => {
  const m = new THREE.MeshLambertMaterial();
  let ranToday = false;
  m.onBeforeCompile = (sh) => {
    ranToday = true;
    patch(sh);
  };
  m.customProgramCacheKey = () => "today";
  manga.materials[slot](m);
  const lib = THREE.ShaderLib.lambert;
  const sh = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  // the phone colours move the fog to this chunk
  sh.fragmentShader = sh.fragmentShader.replace("#include <tonemapping_fragment>", "#include <fog_linear_fragment>\n#include <tonemapping_fragment>");
  m.onBeforeCompile(sh, null);
  ok(ranToday, `${slot}: today's shader patch still runs`);
  ok(m.customProgramCacheKey() !== "today", `${slot}: has its own program`);
  return { m, sh };
};

for (const slot of ["ground", "roads", "skiTrails", "snowPiles"]) {
  const { sh } = compile(slot);
  ok(sh.uniforms.uInkNight, `${slot}: knows when it is night`);
  ok(sh.fragmentShader.indexOf("gl_FragColor") > sh.fragmentShader.indexOf("#include <opaque_fragment>"), `${slot}: writes ink over today's colour`);
  ok(!/fog(_linear)?_fragment/.test(sh.fragmentShader), `${slot}: no haze over the ink`);
}
ok(!compile("roads").sh.fragmentShader.includes("#include <map_fragment>"), "roads: the ink takes the place of today's surface");
ok(!compile("skiTrails").sh.fragmentShader.includes("#include <map_fragment>"), "ski trails: the ink takes the place of today's surface");
ok(compile("lampHalos").sh.fragmentShader.includes("discard"), "lamp halos are left out by day");

const source = (file) => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const markerLine = source("world/pistes.ts").match(/vMarkerHeight = .*;/)[0];
const marker = compile(
  "pisteMarkers",
  (s) => void (s.vertexShader = s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n${markerLine}`)),
);
ok(marker.sh.vertexShader.includes("transformed.xz *= 1.9"), "marker poles are drawn thicker");

const varyings = (text) => [...text.matchAll(/^varying (\w+ \w+);/gm)].map((v) => v[1]);
const drawn = { vertexShader: "", fragmentShader: "" };
groundMaterials.tracks(drawn);
const sent = varyings(source("fx/tracks.ts"));
ok(
  varyings(drawn.fragmentShader).length === 4 && varyings(drawn.fragmentShader).every((v) => sent.includes(v)),
  "tracks: today's vertex shader sends all the ink reads",
);
const spray = { vertexShader: source("fx/skiSpray.ts"), fragmentShader: "" };
groundMaterials.skiSpray(spray);
ok(spray.vertexShader.includes("aSize * 1.8") && spray.vertexShader.includes("varying float vA;"), "ski spray is drawn as bigger lumps");
const feet = new THREE.ShaderMaterial({ fragmentShader: source("npc/rig.ts"), uniforms: {}, transparent: true });
groundMaterials.footShadows(feet);
const inkPass = feet.uniforms.uInkPass;
ok(
  inkPass?.value === 0 && feet.uniforms.uInkIndoors?.value === 0 && feet.fragmentShader.includes("uInkPass > 0.5 ?"),
  "foot shadows know the ink pass and rooms",
);
feet.onBeforeRender();
ok(feet.blending === THREE.NormalBlending, "foot shadows are soft in portraits");
inkPass.value = 1;
feet.onBeforeRender();
ok(
  feet.blending === THREE.CustomBlending && feet.blendDst === THREE.OneMinusSrcColorFactor && feet.blendDstAlpha === THREE.OneFactor,
  "foot shadows darken what is under them and leave its light alone in the ink pass",
);
inkPass.value = 0;

const names = (text) => new Set(text.match(/\b[uv][A-Z]\w*/g));
const drift = (slot, text, ...files) => {
  const known = names(files.map(source).join() + text.slice(0, Math.max(0, text.indexOf("void main() {"))));
  const lost = [...names(text)].filter((n) => !known.has(n));
  ok(names(text).size > 2 && !lost.length, `${slot}: ${files} no longer has ${lost.join(", ")}`);
};
drift("ground", groundShaders.snow() + groundShaders.snowGlow(), "world/terrain.ts");
drift("roads", compile("roads").sh.fragmentShader, "world/roads.ts", "world/streets.ts");
drift("skiTrails", compile("skiTrails").sh.fragmentShader, "world/xcTracks.ts");
let threw = false;
try {
  groundMaterials.skiSpray({ vertexShader: "", fragmentShader: "" });
} catch {
  threw = true;
}
ok(threw, "a game shader that changed under the ink is reported");

for (const slot of Object.keys(groundMaterials)) ok(manga.materials[slot] === groundMaterials[slot], `the manga style uses the ${slot} ink`);
for (const name of Object.keys(groundShaders)) ok(manga.shaders[name] === groundShaders[name], `the manga style uses the ${name} shader`);

if (bad) process.exit(1);
console.log("manga ground: ok");
