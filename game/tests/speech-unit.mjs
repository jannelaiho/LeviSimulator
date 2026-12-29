import { build } from "./helpers/build.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

installBrowserStubs();
Object.assign(globalThis, { location: { search: "?touch" }, screen: { width: 844, height: 390 } });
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
  querySelectorAll: (selector) => {
    asked++;
    return plates.filter((p) => selector.split(", ").includes(p.selector));
  },
  documentElement: makeEl(),
  head: makeEl(),
  body: Object.assign(makeEl(), { appendChild: noop }),
});
globalThis.getComputedStyle = () => ({ visibility: "visible", opacity: "1", paddingLeft: `${notch}px`, paddingRight: `${notch}px` });
let notch = 0;
let clock = 1000;
let asked = 0;
let plates = [];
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
const run = (seconds, width = 1280) => {
  for (let t = 0; t < seconds; t += 0.05) {
    clock += 50;
    bubbles.update(0.05, camera, width, 720);
  }
};
const shown = () => bubbles.root.children.filter((e) => !e.removed);
const styles = () => document.head.children.filter((e) => e.textContent?.includes(".chat-bubble{position:absolute")).length;
const words = () => shown().map((e) => e.children.at(-1).text);
const box = (e) => {
  const [, x, y] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(e.style.transform);
  return { left: x - WIDTH / 2, right: +x + WIDTH / 2, top: y - HEIGHT, bottom: +y };
};
const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

friend(1, 0, "Shall we go?");
ok(shown()[0].className === "chat-bubble" && styles() === 1, "the first typed words, before any caption, have the bubble's style");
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
ok(styles() === 1, "and the style is in the page once");
run(9);

const plate = (selector, left, top, right, bottom) => ({
  selector,
  left,
  top,
  right,
  bottom,
  getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }),
});
for (const [name, p] of [
  ["a message", plate(".toast", 560, 300, 940, 380)],
  ["an alert", plate(".nt-ban", 560, 300, 940, 380)],
  ["the small map", plate(".minimap", 600, 310, 700, 410)],
  ["a chat line", plate(".net-chat:not(.open) .ln", 560, 300, 940, 380)],
  ["a friend's question", plate(".so-line", 560, 300, 940, 380)],
]) {
  friend(4, 0, `Look at ${name}`);
  run(0.5);
  ok(!apart(box(shown()[0]), p), `without ${name} the bubble stands in its place`);
  plates = [p];
  run(0.5);
  ok(shown().length === 1 && apart(box(shown()[0]), p), `on a phone a bubble moves off ${name} that comes up under it`);
  plates = [];
  run(9);
}

notch = 60;
for (const [name, x, p] of [
  ["left", -8, plate(".minimap", 250, 0, 330, 720)],
  ["right", 8, plate(".minimap", 950, 0, 1030, 720)],
]) {
  plates = [p];
  friend(6, x, `By the ${name} edge`);
  run(1, 1279);
  const b = box(shown()[0]);
  ok(apart(b, p) && b.left >= 68 && b.right <= 1279 - 68, `a bubble moved near the ${name} edge keeps out of the notch (${b.left} to ${b.right})`);
  run(9, 1279);
}
notch = 0;
plates = [];
run(0.1);

const mumble = new THREE.Vector3(0, 0, -6);
const cue = () => shown()[0]?.style.opacity;
bubbles.say("Brrr…", mumble, { who: "Kaisa", seconds: 5 });
run(0.5);
ok(Number(cue()) > 0, "the dots over a speaker show");
plates = [plate(".toast", 560, 300, 940, 380)];
run(0.5);
ok(cue() === "0", "and hide while a message lies there");
plates = [];
run(0.5);
ok(Number(cue()) > 0, "and come back after it");
run(9);

asked = 0;
friend(5, 0, "How long is this?");
run(2);
ok(asked > 0 && asked <= 9, `the page is measured four times a second at most (${asked} in 2 s)`);
run(9);
asked = 0;
run(2);
ok(asked === 0, "and not at all while nobody speaks");
process.exit(failed ? 1 : 0);
