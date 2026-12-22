import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
globalThis.document.documentElement ??= { style: { setProperty() {} } };

const out = await build({
  stdin: {
    contents: `export * as THREE from "three"; export { artOwnsScreen, useArtStyle } from "./src/art/hooks.ts"; export { default as manga } from "./src/art/manga/index.ts"; export { AIR } from "./src/art/manga/stocks.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
  loader: { ".css": "text" },
});
const load = async (copy) => import(`data:text/javascript;base64,${Buffer.from(`${out.outputFiles[0].text}\n//${copy}`).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const today = await load("today");
ok(today.artOwnsScreen(true) === false, "today's look keeps the canvas's own edge smoothing");

const { THREE, artOwnsScreen, useArtStyle, manga, AIR } = await load("manga");
useArtStyle(manga);
ok(artOwnsScreen(true) === true, "manga draws the picture itself, so the canvas is made without edge smoothing");

const renderer = { uploads: 0, setRenderTarget() {}, clear() {}, render() {}, initTexture: () => renderer.uploads++ };
const frame = {
  dt: 0,
  time: 0,
  focus: new THREE.Vector3(),
  night: 0,
  outdoor: true,
  scene: new THREE.Scene(),
  camera: new THREE.PerspectiveCamera(),
  lightSteps: new Float32Array(4),
  rim: new Float32Array(4),
  bloom: null,
  picture: null,
};
const screen = manga.screen();
const passes = [screen.mat, screen.print];
const inUse = () => screen.mat.uniforms.castPlace.value[3] === 1;
manga.onWorld({
  renderer,
  heightAt: () => 0,
  shapesNear: () => 0,
  eachTree() {},
  people: () => [],
  player: () => ({ x: 0, y: 0, z: 0 }),
  toLight: new THREE.Vector3(0, 0.5, 1).normalize(),
});

screen.setSize(1280, 720, 4);
screen.render(renderer, frame);
ok(
  passes.every((m) => !("LOW" in m.defines)),
  "medium and high keep the full ink pass",
);
ok(!inUse() && renderer.uploads === 0, "medium and high keep their own shadow map");

const built = passes.map((m) => m.version);
screen.setSize(844, 390, 0);
ok(
  passes.every((m, i) => m.defines.LOW === 1 && m.version > built[i]),
  "switching to low rebuilds both passes in the light version",
);
screen.render(renderer, frame);
ok(inUse() && renderer.uploads === 1, "low draws its ground shadows");
const settled = passes.map((m) => m.version);
screen.setSize(390, 844, 0);
ok(
  passes.every((m, i) => m.version === settled[i]),
  "turning the phone does not rebuild the shaders",
);
screen.render(renderer, { ...frame, outdoor: false });
ok(!inUse(), "rooms get no shadows from the village");
AIR.night = 1;
screen.render(renderer, { ...frame, focus: new THREE.Vector3(50, 0, 0) });
AIR.night = 0;
ok(!inUse() && renderer.uploads === 1, "at night, when no shadows are drawn, moving does not redraw them");
screen.setSize(1280, 720, 4);
ok(
  passes.every((m) => !("LOW" in m.defines)),
  "going back to high brings the full pass back",
);

if (bad) process.exit(1);
