import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
globalThis.document.documentElement ??= { style: { setProperty() {} } };

const root = new URL("..", import.meta.url).pathname;
const out = await buildArt({
  contents: `import "./use-style"; import * as THREE from "three"; import "./src/render/atmosphere.ts"; import "./src/render/style.ts";
      export { THREE }; export { Graphics } from "./src/render/index.ts"; export { quality } from "./src/render/quality.ts"; export { stylePrefs } from "./src/render/style.ts"; export { artLowScreen, artOnFrame, artOnSky, artOnWorld, artOwnsScreen, artScreen, artMaterial } from "./src/art/hooks.ts";`,
  platform: "neutral",
  mainFields: ["module", "main"],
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
const { THREE, Graphics, quality, stylePrefs, artLowScreen, artMaterial, artOnFrame, artOnSky, artOnWorld, artOwnsScreen, artScreen } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

ok(artScreen() === null, "medium and high keep the game's own passes");
ok(artOwnsScreen(), "the canvas is made without edge smoothing of its own, which no tier would see");

const chunk = THREE.ShaderChunk;
ok(
  /castShade\( vFogWorld, vFogDepth \)/.test(chunk.lights_fragment_begin) && /float castShade\(/.test(chunk.lights_pars_begin),
  "the sun asks the ground shadows",
);
ok(/defined\( USE_FOG \) && ! defined\( USE_SHADOWMAP \)/.test(chunk.lights_pars_begin), "a surface with a real shadow map does not");
ok("castMap" in THREE.ShaderLib.lambert.uniforms && "castMap" in THREE.ShaderLib.standard.uniforms, "every lit material gets the shadow texture");

const cloth = new THREE.MeshStandardMaterial();
artMaterial("people", cloth);
ok(
  "PAINTED_ALIVE" in cloth.defines && /#ifdef PAINTED_ALIVE\s+directLight/.test(chunk.lights_fragment_begin),
  "a person is not shaded by their own ground shadow",
);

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
const glowMap = new THREE.Texture();
let slope = 0;
artOnWorld()({
  renderer,
  heightAt: (_x, z) => -z * slope,
  groundGlow: { map: { value: glowMap }, flood: { value: 0.9 }, half: 4000 },
  shapesNear: () => 0,
  eachTree() {},
  people: () => [],
  player: () => ({ x: 0, y: 0, z: 0 }),
  pistes: [],
  toLight: new THREE.Vector3(0, 0.5, 1).normalize(),
});
const frame = { focus: new THREE.Vector3(), outdoor: true, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(60, 2, 0.1, 500) };
const low = artLowScreen();
low.setSize(844, 390, 0);
low.render(renderer, frame);
const inUse = () => THREE.UniformsLib.fog.castPlace.value[3] === 1;
ok(drawn.length === 3 && drawn[0] === low.rt && drawn[1] === low.paint && drawn[2] === null, "low draws the scene, paints it and shows it");
ok(low.brush.uniforms.uLight.value === 0.8 && low.brush.uniforms.uRoom.value === 0, "the brush follows the exposure");
const asked = [...low.brush.fragmentShader.matchAll(/^uniform \w+ ([^;]+);/gm)].flatMap((m) => m[1].split(/,\s*/));
ok(asked.length > 5 && asked.every((name) => name in low.brush.uniforms), "low gives the brush everything it asks for");
ok(inUse() && renderer.uploads === 1, "low draws its ground shadows outdoors");
low.render(renderer, { ...frame, outdoor: false });
ok(low.brush.uniforms.uRoom.value === 1, "indoors the strokes follow the floorboards");
ok(!inUse() && renderer.uploads === 1, "rooms get no shadows from the village");

const mist = new THREE.ShaderMaterial({
  vertexShader: "varying float vA; void main() { vec3 p = position; float size = 0.5 + life * 3.5; float maxPx = 120.0; }",
  fragmentShader: "",
});
artMaterial("cannonSpray", mist);
const flake = new THREE.ShaderMaterial({
  vertexShader: "varying float vA; void main() { gl_PointSize = clamp(flakeSize * vStretch, 1.0, 14.0); }",
  fragmentShader: "",
});
artMaterial("snowfall", flake);
frame.camera.updateMatrixWorld();
const outdoors = { ...frame, lightSteps: new Float32Array(4), picture: null };
artOnFrame()(outdoors);
ok(flake.uniforms.uRise.value === 0, "on flat ground flakes turn grey from the horizon up");
slope = 0.5;
artOnFrame()(outdoors);
ok(Math.abs(flake.uniforms.uRise.value - Math.sin(Math.atan(0.5))) < 1e-6, "in front of a slope flakes stay white up to its top");
ok(mist.uniforms.uFloodMap.value === glowMap && mist.uniforms.uFlood.value.y === 0.9, "loose snow is lit by the floodlights of the ground");
slope = 0;

const dome = new THREE.ShaderMaterial({ fragmentShader: "void main() {}" });
for (const u of ["uZenith", "uMid", "uHorizon", "uCloudLit", "uCloudDark", "uGlow"]) dome.uniforms[u] = { value: new THREE.Color() };
for (const u of ["uCover", "uRidge", "uMoonAmt"]) dome.uniforms[u] = { value: 1 };
artMaterial("sky", dome);
const lights = new THREE.ShaderMaterial({ uniforms: { uAmt: { value: 0 } } });
artMaterial("eventAurora", lights);
const lidOf = ({ event = 0, ...sky }) => {
  lights.uniforms.uAmt.value = event;
  artOnSky()({
    ...{ hours: 22, twilight: 0, sunDeg: -20, sun: 0, sunClear: 0, cloud: 0.6, snow: 0, aurora: 0, wind: 0, blizzard: 0 },
    ...{ uniforms: dome.uniforms, stars: { uAlpha: { value: 1 } }, fog: new THREE.Fog(0, 1, 900), haze: new Float32Array(4) },
    ...{ hemi: new THREE.HemisphereLight(), light: new THREE.DirectionalLight(), group: new THREE.Group() },
    ...sky,
  });
  return dome.uniforms.uLid.value;
};
ok(lidOf({}) === 1, "a cloudy night has a closed lid");
ok(lidOf({ aurora: 0.5 }) < 0.1 && lidOf({ event: 1 }) < 0.1, "northern lights part the clouds");
ok(lidOf({ event: 1, snow: 1 }) === 1, "but not while it snows");

let freed = 0;
for (const t of [low.rt, low.paint]) t.addEventListener("dispose", () => freed++);
low.rest();
ok(freed === 2, "leaving low frees its pictures");

const canvas = {
  ...renderer,
  shadowMap: {},
  info: { reset() {} },
  setPixelRatio() {},
  getPixelRatio: () => 1,
  setSize() {},
  getSize: (out) => out.set(844, 390),
  getDrawingBufferSize: (out) => out.set(844, 390),
};
Object.assign(globalThis, { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 });
globalThis.addEventListener ??= () => {};
quality.set("high");
const gfx = new Graphics(canvas, new THREE.Scene());
ok(gfx.lowScreen === null, "high does not build the low brush");
quality.set("low");
drawn.length = 0;
gfx.render(new THREE.Scene(), frame.camera, true);
const brush = gfx.lowScreen;
ok(brush?.rt.width === 844 && drawn[0] === brush.rt && drawn.at(-1) === null, "switching to low draws with the low brush at the size of the window");
const left = new Set();
for (const t of [brush.rt, brush.paint]) t.addEventListener("dispose", () => left.add(t));
stylePrefs.outlines = false;
gfx.applyStyle();
ok(brush.brush.uniforms.uLine.value < 0.05, "turning outlines off in the settings takes the drawn lines away on low too");
stylePrefs.outlines = true;
quality.set("high");
ok(left.size === 2 && gfx.artScreen() === null, "switching back to high frees the low brush and uses the game's passes");

if (bad) process.exit(1);
