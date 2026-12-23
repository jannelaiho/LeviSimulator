import assert from "node:assert/strict";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

installBrowserStubs();
let clock = 1000;
performance.now = () => clock;
globalThis.innerWidth = 844;
globalThis.innerHeight = 390;
globalThis.getComputedStyle = () => ({ visibility: "visible" });

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
let root;
const lineRect = () => {
  if (!root.style.width) return rect(0, 0, 0, 0);
  const width = parseFloat(root.style.width);
  const bottom = innerHeight - (parseFloat(root.style.bottom.replace("calc(", "")) || 12);
  return rect(parseFloat(root.style.left) + width / 2 - 100, bottom - 24, 200, 24);
};
const makeEl = () => ({
  style: {},
  classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  offsetHeight: 24,
  isConnected: true,
  append: noop,
  remove: noop,
  getBoundingClientRect: lineRect,
});
let obstacles = [];
Object.assign(document, {
  createElement: makeEl,
  createTextNode: (t) => ({ text: t }),
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => obstacles.map((r) => ({ getBoundingClientRect: () => r })),
  documentElement: { classList: { contains: (c) => c === "touch" } },
  head: makeEl(),
  body: { append: (el) => (root = el) },
});

const out = await buildArt({ contents: `export { subtitles } from "./src/ui/subtitles.ts";` });
const { subtitles } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const run = () => {
  clock += 300;
  subtitles.tick();
};
const place = () => `${root.style.left} ${root.style.bottom} ${root.style.width}`;
const panel = (left, width) => rect(left, 300, width, 90);

const first = subtitles.offer("Shall we go?", "Aino", 2, 5);
run();
const free = place();

obstacles = [panel(600, 244)];
run();
assert.equal(place(), free, "a panel beside a running line leaves it where it is");

obstacles = [panel(0, 400)];
run();
const moved = place();
assert.notEqual(moved, free, "a panel that would cover the line moves it");

obstacles = [];
run();
assert.equal(place(), moved, "the line stays after the panel has gone");

subtitles.drop(first);
subtitles.offer("Now then", "Aino", 2, 5);
subtitles.tick();
assert.equal(place(), free, "the next line is placed afresh at once");

globalThis.innerWidth = 667;
run();
assert.notEqual(place(), free, "a turned or resized screen places the line again");
console.log("subtitles: PASS");
