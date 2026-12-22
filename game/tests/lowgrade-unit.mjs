import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * as THREE from "three"; import "./src/render/atmosphere.ts"; export { beginLowGrade, endLowGrade, lowGradeUniforms, GRADE_GLSL } from "./src/render/lowGrade.ts"; export { Breath } from "./src/fx/breath.ts"; export { SkiSpray } from "./src/fx/skiSpray.ts"; export { Snowfall } from "./src/world/snowfall.ts"; export { Sprites, Aurora as EventAurora } from "./src/events/fx.ts"; export { Aurora } from "./src/render/aurora.ts"; export { AvantoWater } from "./src/interiors/avantoWater.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const { THREE, beginLowGrade, endLowGrade, lowGradeUniforms, GRADE_GLSL, Breath, SkiSpray, Snowfall, Sprites, EventAurora, Aurora, AvantoWater } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

for (const name of ["basic", "lambert", "phong", "standard", "physical", "points", "sprite", "dashed"]) {
  const lib = THREE.ShaderLib[name];
  const f = lib.fragmentShader;
  const fog = f.indexOf("#include <fog_linear_fragment>");
  ok(fog > 0 && fog < f.indexOf("#include <tonemapping_fragment>") && !f.includes("#include <fog_fragment>"), `${name}: fog is mixed in before tone mapping`);
  const mine = THREE.UniformsUtils.clone(lib.uniforms);
  ok(mine.gradeHi?.value === lowGradeUniforms().gradeHi.value && !!mine.fogLinear, `${name}: a material shares the one set of grade values`);
}

const snowfall = new Snowfall(8);
const iceHole = new THREE.Scene();
new AvantoWater(iceHole, 0, 0, 1, 1, new THREE.Vector3());
for (const [name, points, fogged] of [
  ["breath", new Breath(new THREE.Scene()).points, true],
  ["ski spray", new SkiSpray(new THREE.Scene(), () => 0).points, true],
  ["ice hole water", iceHole.getObjectByName("avanto-water"), true],
  ["falling snow", snowfall.points, false],
  ["falling snow near the camera", snowfall.points.children[0], false],
  ["northern lights", new Aurora(true).mesh, false],
  ["event northern lights", new EventAurora().mesh, false],
  ["event puffs", new Sprites(4, false, "puffs").points, false],
]) {
  const { fragmentShader, uniforms } = points.material;
  const tail = fogged
    ? /#include <fog_linear_fragment>\s*#include <tonemapping_fragment>\s*#include <colorspace_fragment>/
    : /#include <tonemapping_fragment>\s*#include <colorspace_fragment>/;
  ok(
    tail.test(fragmentShader) && !fragmentShader.includes("#include <fog_fragment>"),
    `${name}: ${fogged ? "fog, then " : ""}tone mapping, then screen colours`,
  );
  ok(uniforms.gradeHi?.value === lowGradeUniforms().gradeHi.value, `${name}: shares the one set of grade values`);
}
ok(
  !new Sprites(4, true, "flames").points.material.fragmentShader.includes("tonemapping_fragment"),
  "event flames: added light stays as it is, converted it would pile up to white",
);

ok(
  /^\s*#ifndef (\w+)\s+#define \1\b[\s\S]*#endif\s*$/.test(GRADE_GLSL) && THREE.ShaderChunk.tonemapping_pars_fragment.includes(GRADE_GLSL),
  "the grade may appear twice in one shader: the final pass gets it from three's tone-mapping chunk as well",
);

const hi = lowGradeUniforms().gradeHi.value;
ok(hi[3] === 0, "nothing is graded until a frame without the final pass begins");
beginLowGrade([0.9, 1, 1.1], [1.1, 1, 0.9], 1.25, [0, 0, 0.01]);
ok(hi[3] === 1 && Math.abs(hi[0] - 1.1) < 1e-6 && lowGradeUniforms().gradeLo.value[3] === 1.25, "the frame's palette reaches the shared values");
endLowGrade();
ok(hi[3] === 0, "the grade is off again after the frame, so previews and the final pass stay as they are");

const scene = new THREE.Scene();
const fog = new THREE.Fog("#2b2f38", 1, 38);
const [fogColor, background] = [fog.color, new THREE.Color("#2b2f38")];
scene.fog = fog;
scene.background = background;
const renderer = { toneMappingExposure: 1 };
const { fogLinear, fogFinished } = THREE.UniformsLib.fog;
const near = (a, b, d) => a.every((v, i) => Math.abs(v - b[i]) <= d);

scene.onBeforeRender(renderer);
ok(fog.color === fogColor && scene.background === background, "a scene drawn with the final pass keeps its own colours");
ok(
  near([...fogLinear.value], fogColor.toArray(), 1e-6) && near([...fogFinished.value], fogColor.toArray(), 1e-6),
  "its fog reaches the shaders in linear light",
);
scene.onAfterRender();

beginLowGrade([0.88, 0.97, 1.14], [1.07, 1.0, 0.91], 1.1, [0.002, 0.005, 0.009]);
scene.onBeforeRender(renderer);
const shown = scene.background.getHex();
ok(
  near([shown >> 16, (shown >> 8) & 255, shown & 255], [23, 33, 52], 2),
  `without the final pass a plain background is graded and tone mapped (${shown.toString(16)})`,
);
ok(fog.color.equals(scene.background), "fog and a background of the same colour still match, so the ground fades out");
ok(
  near([...fogLinear.value], fogColor.toArray(), 1e-6) && near([...fogFinished.value], fog.color.toArray(), 1e-6),
  "tone-mapped surfaces get the raw fog, the others the finished one",
);
scene.onAfterRender();
endLowGrade();
ok(fog.color === fogColor && scene.background === background && background.getHex() === 0x2b2f38, "the scene has its own colours back after the frame");

process.exit(bad ? 1 : 0);
