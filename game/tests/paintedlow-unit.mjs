import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
globalThis.document.documentElement ??= { style: { setProperty() {} } };

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `import "./use-style"; import * as THREE from "three"; import "./src/render/atmosphere.ts"; import "./src/render/style.ts";
      export { THREE }; export { artLowScreen, artOnWorld, artOwnsScreen, artScreen, artMaterial } from "./src/art/hooks.ts";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  nodePaths: [`${root}node_modules`],
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
  loader: { ".css": "text" },
  plugins: [
    {
      name: "use-style",
      setup(b) {
        b.onResolve({ filter: /^\.\/use-style$/ }, () => ({ path: "use-style", namespace: "test" }));
        b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
          contents: `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/painted/index.ts"; useArtStyle(style);`,
          resolveDir: root,
        }));
      },
    },
  ],
});
const { THREE, artLowScreen, artMaterial, artOnWorld, artOwnsScreen, artScreen } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

ok(artScreen() === null, "medium and high keep the game's own passes");
ok(artOwnsScreen(true) && !artOwnsScreen(false), "only on low is the canvas made without its own edge smoothing");

const chunk = THREE.ShaderChunk;
ok(
  /castShade\( vFogWorld, vFogDepth \)/.test(chunk.lights_fragment_begin) && /float castShade\(/.test(chunk.lights_pars_begin),
  "the sun asks the ground shadows",
);
ok(/defined\( USE_FOG \) && ! defined\( USE_SHADOWMAP \)/.test(chunk.lights_pars_begin), "a surface with a real shadow map does not");
ok("castMap" in THREE.ShaderLib.lambert.uniforms && "castMap" in THREE.ShaderLib.standard.uniforms, "every lit material gets the shadow texture");

const cloth = new THREE.MeshStandardMaterial();
artMaterial("people", cloth);
const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
cloth.onBeforeCompile(shader);
ok(shader.fragmentShader.startsWith("#define PAINTED_ALIVE\n"), "a person is not shaded by their own ground shadow");

const drawn = [];
let target = null;
const renderer = {
  toneMappingExposure: 0.8,
  uploads: 0,
  setRenderTarget: (t) => {
    target = t;
  },
  render: () => drawn.push(target),
  initTexture: () => renderer.uploads++,
};
artOnWorld()({
  renderer,
  heightAt: () => 0,
  shapesNear: () => 0,
  eachTree() {},
  people: () => [],
  player: () => ({ x: 0, y: 0, z: 0 }),
  toLight: new THREE.Vector3(0, 0.5, 1).normalize(),
});
const frame = { focus: new THREE.Vector3(), outdoor: true, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(60, 2, 0.1, 500) };
const low = artLowScreen();
low.setSize(844, 390, 0);
low.render(renderer, frame);
const inUse = () => THREE.UniformsLib.fog.castPlace.value[3] === 1;
ok(drawn.length === 3 && drawn[0] === low.rt && drawn[1] === low.paint && drawn[2] === null, "low draws the scene, paints it and shows it");
ok(low.brush.uniforms.uLight.value === 0.8, "the brush follows the exposure");
ok(inUse() && renderer.uploads === 1, "low draws its ground shadows outdoors");
low.render(renderer, { ...frame, outdoor: false });
ok(!inUse() && renderer.uploads === 1, "rooms get no shadows from the village");

let freed = 0;
for (const t of [low.rt, low.paint]) t.addEventListener("dispose", () => freed++);
low.rest();
ok(freed === 2, "leaving low frees its pictures");

if (bad) process.exit(1);
