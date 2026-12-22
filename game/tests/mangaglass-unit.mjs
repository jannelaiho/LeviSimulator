import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { keepLightUnderGlass } from "./src/art/manga/seeThrough.ts"; export { INK_PASS } from "./src/art/manga/page.ts"; export * as THREE from "three";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { keepLightUnderGlass, INK_PASS, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
  if (!cond) failed++;
};
const drawn = (options, pass = 1) => {
  const m = new THREE.MeshBasicMaterial(options);
  INK_PASS.value = pass;
  m.onBeforeRender();
  INK_PASS.value = 0;
  return m;
};
const keepsAlpha = (m) => m.blending === THREE.CustomBlending && m.blendSrcAlpha === THREE.ZeroFactor && m.blendDstAlpha === THREE.OneFactor;

ok(drawn({ transparent: true }).blending === THREE.NormalBlending, "nothing changes before the style is set up");
keepLightUnderGlass();
const glass = drawn({ transparent: true });
ok(
  keepsAlpha(glass) && glass.blendSrc === THREE.SrcAlphaFactor && glass.blendDst === THREE.OneMinusSrcAlphaFactor,
  "glass blends its colour as before and leaves the alpha under it",
);
ok(drawn({ transparent: true, blending: THREE.AdditiveBlending }).blending === THREE.AdditiveBlending, "a light beam still turns ink into paper");
ok(drawn({ transparent: true, premultipliedAlpha: true }).blendSrc === THREE.OneFactor, "premultiplied colour is not multiplied again");
ok(drawn({}).blending === THREE.NormalBlending, "solid things keep writing their own light");
ok(drawn({ transparent: true, blending: THREE.NoBlending }).blending === THREE.NoBlending, "a material that writes its own ink keeps doing so");
ok(drawn({ transparent: true }, 0).blending === THREE.NormalBlending, "portraits and video pictures are left alone");
glass.transparent = false;
INK_PASS.value = 1;
glass.onBeforeRender();
ok(glass.blending === THREE.NormalBlending, "a faded thing that turns solid again writes its own light again");
const tag = drawn({ transparent: true, depthTest: false });
ok(tag.blending === THREE.NormalBlending, "a name tag over the picture brings its own light, whatever stands behind it");
const sprite = (fog) => {
  const m = new THREE.SpriteMaterial({ transparent: true, fog });
  INK_PASS.value = 1;
  m.onBeforeRender();
  INK_PASS.value = 0;
  return m;
};
ok(sprite(false).blending === THREE.NormalBlending, "a quest mark in front of a shaded wall brings its own light");
ok(keepsAlpha(sprite(true)), "a puff of smoke still leaves the light under it");
const pane = drawn({ transparent: true });
pane.onBeforeRender();
ok(pane.blending === THREE.NormalBlending, "a portrait drawn after the ink pass blends as today");
process.exit(failed ? 1 : 0);
