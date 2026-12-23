import { build } from "./helpers/build.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

installBrowserStubs();
const WIDTH = 200,
  HEIGHT = 40;
const makeEl = () => ({
  style: {},
  classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  offsetWidth: WIDTH,
  offsetHeight: HEIGHT,
  offsetParent: {},
  children: [],
  append(...kids) {
    this.children.push(...kids);
  },
  remove() {
    this.removed = true;
  },
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
});
Object.assign(document, {
  createElement: makeEl,
  createTextNode: (t) => ({ text: t }),
  getElementById: () => null,
  querySelectorAll: () => [],
  documentElement: makeEl(),
  head: makeEl(),
  body: Object.assign(makeEl(), { appendChild: noop }),
});
globalThis.getComputedStyle = () => ({});
let clock = 1000;
performance.now = () => clock;

const out = await build({
  stdin: {
    contents: `export { Bubbles } from "./src/npc/talk.ts"; export { subtitles } from "./src/ui/subtitles.ts"; export * as THREE from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { Bubbles, subtitles, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
camera.updateMatrixWorld();
const captions = [];
const offer = subtitles.offer.bind(subtitles);
subtitles.offer = (text, ...rest) => (captions.push(text), offer(text, ...rest));

const bubbles = new Bubbles(makeEl());
const friend = (speaker, x, text) => {
  const pos = new THREE.Vector3(x, 0, -6);
  bubbles.say(text, pos, { who: `P${speaker}`, seconds: 5, worldBubble: true, caption: false, speaker, follow: () => pos });
};
const run = (seconds) => {
  for (let t = 0; t < seconds; t += 0.05) {
    clock += 50;
    bubbles.update(0.05, camera, 1280, 720);
  }
};
const shown = () => bubbles.root.children.filter((e) => !e.removed);
const words = () => shown().map((e) => e.children.at(-1).text);
const box = (e) => {
  const [, x, y] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(e.style.transform);
  return { left: x - WIDTH / 2, right: +x + WIDTH / 2, top: y - HEIGHT, bottom: +y };
};
const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

friend(1, 0, "Shall we go?");
run(0.5);
friend(2, 0.4, "Yes, let's");
run(0.5);
friend(3, -0.4, "Wait for me");
run(1);
ok(words().join("|") === "Shall we go?|Yes, let's|Wait for me", "three friends side by side can all be read");
const boxes = shown().map(box);
ok(apart(boxes[0], boxes[1]) && apart(boxes[1], boxes[2]) && apart(boxes[0], boxes[2]), "and no bubble covers another");
ok(captions.length === 0, "typed words, already in the chat log, get no caption");

friend(1, 0, "Now then");
run(1);
ok(words().join("|") === "Yes, let's|Wait for me|Now then", "a player's next words take the place of their last");
run(9);
ok(shown().length === 0, "bubbles go in the end");

const spot = new THREE.Vector3(0, 0, -6);
bubbles.say("Moi!", spot, { who: "Aino", follow: () => spot });
run(0.3);
bubbles.say("Terve!", spot, { who: "Aino", follow: () => spot });
run(1);
ok(words().join("|") === "Terve!", "a speaker without an id still says one thing at a time");
ok(captions.join("|") === "Moi!|Terve!", "and what is only heard gets a caption");
process.exit(failed ? 1 : 0);
