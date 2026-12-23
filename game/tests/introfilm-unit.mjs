import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
globalThis.location = { href: "https://x.fi/", search: "" };
globalThis.innerWidth = 800;
globalThis.innerHeight = 400;
const left = new Set();
const thing = (name) => {
  left.add(name);
  return () => left.delete(name);
};
globalThis.film = { thing, breaks: "" };
globalThis.window = globalThis;
const keys = new Set();
globalThis.addEventListener = (t, f) => keys.add(f);
globalThis.removeEventListener = (t, f) => keys.delete(f);
let frames = [];
globalThis.requestAnimationFrame = (f) => frames.push(f);
globalThis.cancelAnimationFrame = () => (frames = []);
const chrome = { style: { visibility: "" } };
const el = () => ({ style: {}, getContext: () => null, remove() {} });
globalThis.document = { createElement: el, querySelectorAll: () => [chrome] };

const swap = {
  "intro/shots.ts": `export class Stage {
    constructor() { this.gone = film.thing("stage"); }
    cam = { position: { set() {} }, updateMatrixWorld() {} };
    root = { traverse() {} };
    cards = []; cues = []; music = []; info = []; total = 1; titleAt = 0;
    cast = { begin() {}, end() {} };
    shots = [{ name: "a", start: 0, dur: 1, tod: 20, wx: { snow: 1 }, run: () => { if (film.breaks === "shot") throw new Error("shot"); } }];
    hideAll() {} setPointScale() {}
    dispose() { this.gone(); if (film.breaks === "cleanup") throw new Error("cleanup"); }
  }`,
  "intro/overlay.ts": `export class Overlay {
    constructor() { if (film.breaks === "build") throw new Error("build"); this.gone = film.thing("overlay"); }
    root = {}; update() {} dispose() { this.gone(); }
  }`,
  "intro/audio.ts": `export class IntroAudio { warm() { this.gone = film.thing("sound"); } update() {} heardT() { return null; } stop() { this.gone(); } }`,
  "intro/particles.ts": `export const disposeParticleTextures = () => {};`,
  "intro/props.ts": `export const disposePropTextures = () => {};`,
  "cutscene/holdSkip.ts": `export const RELEASE = ["keyup"]; export class HoldSkip { gone = film.thing("skip"); frame() {} down() {} up() {} dispose() { this.gone(); } }`,
  "render/budget.ts": `export const capFog = () => {}, distanceCull = () => {}, restoreCull = () => {};`,
  "drive/vehicleLook.ts": `export const skyNight = () => 0;`,
};
const out = await buildArt({
  define: { "import.meta.env": "{}" },
  contents: `export { playIntro } from "../places/levi/content/intro/index.ts"; export { weather } from "./src/render/weather.ts";`,
  plugins: [
    {
      name: "stand-ins",
      setup(b) {
        for (const [file, contents] of Object.entries(swap)) b.onLoad({ filter: new RegExp(`/${file.replaceAll(".", "\\.")}$`) }, () => ({ contents }));
      },
    },
  ],
});
const { playIntro, weather } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const play = async (breaks) => {
  globalThis.film.breaks = breaks;
  const npcs = { name: "npcs", visible: true };
  const hours = [];
  const renderer = { domElement: { style: {}, height: 400 }, toneMappingExposure: 1, render() {} };
  const scene = { add() {}, traverse: (f) => f(npcs) };
  const world = { setTimeOfDay: (h) => hours.push(h), update() {} };
  const snow = weather.snow;
  let end = "";
  let hiddenMeanwhile = false;
  const over = playIntro({ renderer, scene, world, container: {} }).then(
    () => (end = "over"),
    (e) => (end = e.message),
  );
  for (let ms = 0; !end && ms < 3000; ms += 100) {
    await new Promise((r) => setTimeout(r, 0));
    hiddenMeanwhile ||= !npcs.visible;
    for (const f of frames.splice(0)) f(ms);
  }
  await Promise.race([over, new Promise((r) => setTimeout(r, 1000))]);
  const back = npcs.visible && chrome.style.visibility === "" && weather.snow === snow && hours.at(-1) === 11;
  return { end, back, clean: !left.size && !keys.size && !frames.length, hiddenMeanwhile };
};

const { error } = console;
const logged = [];
console.error = (...a) => logged.push(a);
{
  const r = await play("");
  ok(r.end === "over" && r.hiddenMeanwhile, "the film plays to its end over a village without people");
  ok(r.back && r.clean, "and puts everything back");
}
{
  const r = await play("build");
  ok(r.end === "build", "a film that breaks while it is built says so");
  ok(r.back && r.clean, "and puts back what it had changed by then");
}
{
  const r = await play("shot");
  ok(r.end === "shot", "a film that breaks in the middle of a shot stops there");
  ok(r.back && r.clean, "and leaves no key, sound or frame behind");
}
{
  const r = await play("cleanup");
  ok(r.end === "over" && r.back && r.clean && logged.length === 1, "one step of the clean-up that breaks is logged and does not stop the others");
}
console.error = error;
process.exit(failed ? 1 : 0);
