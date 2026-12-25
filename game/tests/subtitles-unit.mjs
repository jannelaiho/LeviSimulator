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
let lineWidth = () => 200;
const lineRect = () => {
  if (!root.style.width) return rect(0, 0, 0, 0);
  const width = parseFloat(root.style.width);
  const bottom = innerHeight - (parseFloat(root.style.bottom.replace("calc(", "")) || 12);
  return rect(parseFloat(root.style.left) + (width - lineWidth(width)) / 2, bottom - 24, lineWidth(width), 24);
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
const second = subtitles.offer("Now then", "Aino", 2, 5);
subtitles.tick();
assert.equal(place(), free, "the next line is placed afresh at once");

globalThis.innerWidth = 667;
run();
assert.notEqual(place(), free, "a turned or resized screen places the line again");
lineWidth = (column) => column;
obstacles = [rect(0, 300, 260.3, 90), panel(600, 67)];
subtitles.drop(second);
subtitles.offer("A line long enough to wrap and fill its whole gap", "Aino", 2, 5);
subtitles.tick();
const full = place();
obstacles = [obstacles[0]];
run();
assert.equal(place(), full, "a line filling its gap to a fraction of a pixel is not covered");
obstacles = [];
let open = false;
let wheel = rect(238, 40, 368, 320);
lineWidth = () => 200;
const doc = document.documentElement.classList.contains;
document.documentElement.classList.contains = (c) => (c === "choice-open" ? open : doc(c));
document.querySelector = (q) => (q === ".rwheel.choice" ? { isConnected: true, getBoundingClientRect: () => wheel } : null);
const line = subtitles.offer("Under the wheel", "Aino", 2, 5);
run();
assert.equal(line.el.style.visibility ?? "", "", "a caption shows while no wheel is open");
open = true;
run();
assert.equal(line.el.style.visibility, "hidden", "a caption the wheel would cut is not shown");
wheel = rect(238, 0, 368, 100);
run();
assert.equal(line.el.style.visibility, "", "a caption clear of the wheel stays");
wheel = rect(238, 40, 368, 320);
run();
open = false;
subtitles.tick();
assert.equal(line.el.style.visibility, "", "it is back as the wheel closes");
console.log("subtitles: PASS");
