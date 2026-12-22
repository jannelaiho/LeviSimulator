import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({ contents: `export * as THREE from "three"; export { default as manga } from "./src/art/manga/index.ts";` });
const { THREE, manga } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const colours = (glsl) => [...glsl.matchAll(/gl_FragColor = vec4\((.*)\);/g)].map((m) => m[1].trim());
const compiled = (m) => {
  const sh = { uniforms: {}, vertexShader: "", fragmentShader: "void main() {\n#include <opaque_fragment>\n}" };
  m.onBeforeCompile(sh, null);
  return sh.fragmentShader;
};

const twinkle = "a *= 0.65 + 0.35 * sin(age * 31.0 + aDir.w * 7.0);";
const vertexShader = `attribute float aSize; uniform float uScale; void main() { gl_PointSize = uScale * aSize; ${twinkle} }`;
for (const slot of ["breath", "skiSpray", "eventFlames", "eventPuffs", "fireworks"]) {
  const m = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: "void main() { gl_FragColor = vec4( 1.0 ); }",
    transparent: true,
    blending: THREE.AdditiveBlending,
  });
  manga.materials[slot](m);
  if (slot === "fireworks") ok(!m.vertexShader.includes("sin("), "a firework fades without blinking");
  const written = colours(m.fragmentShader);
  ok(m.blending === THREE.NoBlending, `${slot}: replaces what is under it, so no glow is left around it`);
  ok(written.length === 1 && /, 1\.0, .*, 0\.0$/.test(written[0]), `${slot}: writes only the marks of paper and the middle tone, not ${written}`);
}

const light = new THREE.SpriteMaterial({ blending: THREE.AdditiveBlending, depthTest: false });
manga.materials.guidingLight(light);
ok(
  light.blending === THREE.NoBlending && /, 0\.0$/.test(colours(compiled(light))[0]),
  "the light of a dream is a mark, so it shows over the sky and through walls",
);

const floor = new THREE.MeshBasicMaterial();
manga.materials.danceFloor(floor);
const [, dim, lit] = compiled(floor)
  .match(/mix\( ([\d.]+), ([\d.]+), mangaLit \)/)
  .map(Number);
ok(lit > dim && lit - dim < 0.2, `the dance floor does not flash: its tiles go from ${dim} to ${lit}`);

const drones = new THREE.PointsMaterial();
manga.materials.sparks(drones);
ok(compiled(drones).includes("gl_PointCoord"), "a spark that is a point is round");
const flame = new THREE.MeshBasicMaterial();
manga.materials.sparks(flame);
ok(!compiled(flame).includes("gl_PointCoord"), "a spark that is a mesh has no point to be round in");

console.log(bad ? `${bad} failed` : "manga air: all passed");
process.exit(bad ? 1 : 0);
