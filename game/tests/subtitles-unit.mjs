import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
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
  const top = parseFloat(root.style.top);
  if (top >= 0) return rect(parseFloat(root.style.left) + (width - lineWidth(width)) / 2, top, lineWidth(width), 24);
  const bottom = innerHeight - (parseFloat(root.style.bottom.replace("calc(", "")) || 12);
  return rect(parseFloat(root.style.left) + (width - lineWidth(width)) / 2, bottom - 24, lineWidth(width), 24);
};
const classes = () => {
  const has = new Set();
  return { add: (c) => has.add(c), remove: (c) => has.delete(c), toggle: (c, on) => (on ? has.add(c) : has.delete(c)), contains: (c) => has.has(c) };
};
const makeEl = () => ({
  style: {},
  classList: classes(),
  offsetHeight: 24,
  isConnected: true,
  append: noop,
  remove: noop,
  getBoundingClientRect: lineRect,
});
let obstacles = [];
let mode = "foot";
const drvPanel = { classList: classes() };
Object.assign(document, {
  createElement: makeEl,
  createTextNode: (t) => ({ text: t }),
  getElementById: () => null,
  querySelector: (q) => (q === ".drv-panel" ? drvPanel : q.includes('data-m="drive"') && mode === "drive" ? {} : null),
  querySelectorAll: (q) => obstacles.filter((r) => !r.plate || q.includes(r.plate)).map((r) => ({ getBoundingClientRect: () => r })),
  documentElement: { classList: { contains: (c) => c === "touch" || c === "phone" } },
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
const third = subtitles.offer("A line long enough to wrap and fill its whole gap", "Aino", 2, 5);
subtitles.tick();
const full = place();
obstacles = [obstacles[0]];
run();
assert.equal(place(), full, "a line filling its gap to a fraction of a pixel is not covered");
subtitles.drop(third);

const shown = (...subs) => subs.map((s) => !s.el.classList.contains("waits"));
const talk = subtitles.offer("Mind the reindeer", "Aino", 2, 5);
const later = () => (clock += 1000);
later();
const newsA = subtitles.offer("Traffic: two reindeer collisions today", "Unto", 1, 5);
run();
assert.deepEqual(shown(talk, newsA), [true, true], "on foot captions stack as before");
assert.equal(drvPanel.classList.contains("captioned"), false, "on foot the speed panel is left alone");

mode = "drive";
run();
assert.deepEqual(shown(talk, newsA), [true, false], "in a car on a phone the more important caption shows alone");
assert.equal(drvPanel.classList.contains("captioned"), true, "the car's name makes room for a caption");
subtitles.drop(talk);
assert.deepEqual(shown(newsA), [true], "the waiting caption shows once the other has gone");

lineWidth = () => 150;
obstacles = [panel(0, 250)];
run();
const narrow = place();
obstacles = [];
later();
run();
assert.equal(place(), narrow, "a running caption stays where it is in a car too");
later();
const newsB = subtitles.offer("Poliisi notice: a quiet day", "Unto", 1, 5);
assert.deepEqual(shown(newsA, newsB), [false, true], "the next line takes over at once, not a quarter of a second later");
run();
assert.notEqual(place(), narrow, "each caption in a car is placed afresh");

lineWidth = (column) => column;
globalThis.innerWidth = 568;
globalThis.innerHeight = 320;
const map = { ...rect(16, 8, 98, 98), plate: ".minimap" };
const menu = rect(468, 8, 88, 44);
obstacles = [map, menu, rect(142, 270, 72, 40), rect(346, 250, 200, 60)];
run();
assert.equal(root.style.bottom, "auto", "with no room below the car the caption goes to the sky");
const top = parseFloat(root.style.top);
const left = parseFloat(root.style.left);
const right = left + parseFloat(root.style.width);
assert.ok(top + 24 < innerHeight * 0.5, "a caption in the sky ends above the car");
assert.ok(left >= map.right && (right <= menu.left || top >= menu.bottom), "it keeps off the map and the menu buttons");

const message = { ...rect(366, 24, 190, 41), plate: ".toast" };
obstacles.push(message);
clock += 300;
later();
subtitles.tick();
assert.equal(root.style.bottom, "auto", "a message at the top does not push the caption down over the car");
const skyTop = parseFloat(root.style.top);
const skyRight = parseFloat(root.style.left) + parseFloat(root.style.width);
assert.ok(skyRight <= message.left || skyTop >= message.bottom || skyTop + 24 <= message.top, "and the message stays readable");

const open = [...obstacles];
obstacles = [...open, rect(116, 8, 440, 130)];
run();
assert.notEqual(root.style.bottom, "auto", "with the sky full too the caption has to go over the car");
obstacles = open;
run();
assert.equal(root.style.bottom, "auto", "and leaves it as soon as the sky is free");

const stars = { ...rect(312, 11, 140, 26), plate: ".wanted" };
obstacles = [map, menu, ...open.slice(2, 4), stars];
later();
run();
const starsLeft = parseFloat(root.style.left);
const starsTop = parseFloat(root.style.top);
assert.equal(root.style.bottom, "auto", "the caption stays in the sky beside the police stars");
assert.ok(starsLeft + parseFloat(root.style.width) <= stars.left || starsTop >= stars.bottom, "and does not cover them");

mode = "foot";
run();
assert.equal(root.style.top, "", "out of the car the caption is back at the bottom");
assert.deepEqual(shown(newsA, newsB), [true, true], "out of the car captions stack again");
assert.equal(drvPanel.classList.contains("captioned"), false, "the speed panel is let go");
subtitles.drop(newsA);
subtitles.drop(newsB);
obstacles = [];
let wheelOpen = false;
let wheel = rect(238, 40, 368, 320);
lineWidth = () => 200;
const doc = document.documentElement.classList.contains;
document.documentElement.classList.contains = (c) => (c === "choice-open" ? wheelOpen : doc(c));
document.querySelector = (q) => (q === ".rwheel.show" ? { isConnected: true, getBoundingClientRect: () => wheel } : null);
const line = subtitles.offer("Under the wheel", "Aino", 2, 5);
run();
assert.equal(line.el.style.visibility ?? "", "", "a caption shows while no wheel is open");
wheelOpen = true;
run();
assert.equal(line.el.style.visibility, "hidden", "a caption the wheel would cut is not shown");
wheel = rect(238, 0, 368, 100);
run();
assert.equal(line.el.style.visibility, "", "a caption clear of the wheel stays");
wheel = rect(238, 40, 368, 320);
run();
wheelOpen = false;
subtitles.tick();
assert.equal(line.el.style.visibility, "", "it is back as the wheel closes");
document.documentElement.classList.contains = (c) => (c === "wheel-open" ? true : doc(c));
run();
assert.equal(line.el.style.visibility, "hidden", "the gear and emote wheel hides it too");

const unended = globSync("src/**/*.ts").filter((f) => /^\s*subtitles\s*\.offer\(/m.test(readFileSync(f, "utf8")));
assert.deepEqual(unended, [], "whoever offers a caption keeps it to drop it: a caption never ends by itself");
console.log("subtitles: PASS");
