import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * as THREE from "three"; import "./src/render/atmosphere.ts"; export { beginLowGrade, endLowGrade, lowGradeUniforms, GRADE_GLSL } from "./src/render/lowGrade.ts";`,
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
const { THREE, beginLowGrade, endLowGrade, lowGradeUniforms, GRADE_GLSL } = await import(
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
scene.fog = new THREE.Fog("#808080", 1, 10);
scene.onBeforeRender();
ok(Math.abs(THREE.UniformsLib.fog.fogLinear.value[0] - scene.fog.color.r) < 1e-6, "a scene's own fog colour is used, in linear light");

process.exit(bad ? 1 : 0);
