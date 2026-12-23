import { build } from "./helpers/build.mjs";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

installBrowserStubs();
console.info = () => {};
let gpu = "";
let cards = 0;
document.documentElement = { classList: { add() {} } };
document.createElement = () => ({
  getContext: () => ({
    lookedUp: cards++,
    getExtension: (name) => (name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 1 } : null),
    getParameter: () => gpu,
  }),
});

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { quality } from "./src/render/quality.ts"; export { frameCap } from "./src/render/frameCap.ts"; export { TOUCH, LOW_END } from "./src/ui/device.ts";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  loader: { ".css": "text" },
  write: false,
  logLevel: "silent",
});

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const note = (key) => localStorage.getItem(key);
const newPlayer = (name, { touch = false, memory, search = "" } = {}) => {
  globalThis.localStorage = memStorage();
  window.name = "";
  gpu = name;
  globalThis.matchMedia = (q) => ({ matches: touch && q === "(pointer: coarse)" });
  globalThis.screen = touch ? { width: 1280, height: 800 } : { width: 1920, height: 1080 };
  globalThis.location = { search, href: "http://localhost/" };
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent: "node", maxTouchPoints: touch ? 5 : 0, deviceMemory: memory },
    configurable: true,
  });
};

let visits = 0;
/** Plays on a made-up screen. `frameMs(tier, second)` is how long one picture takes to make. */
const visit = async (hz = 60) => {
  const { quality, frameCap } = await import("data:text/javascript;base64," + Buffer.from(`${out.outputFiles[0].text}\n//${visits++}`).toString("base64"));
  const refresh = 1000 / hz;
  let now = 0;
  let last = 0;
  const changes = [];
  quality.onChange((t) => changes.push(t));
  const play = (seconds, frameMs, { active = true, limit } = {}) => {
    const from = now;
    while (now - from < seconds * 1000) {
      now += refresh;
      const cap = limit ?? frameCap.limit(false);
      if (!frameCap.due(now, cap)) continue;
      now += Math.max(0, Math.ceil(frameMs(quality.tier, (now - from) / 1000) / refresh) - 1) * refresh;
      quality.watchPace(now - last, active, cap);
      last = now;
    }
  };
  const skip = (seconds) => (now += seconds * 1000);
  return { quality, play, skip, changes };
};
const fine = () => 8;
const slowOnHigh = (t) => (t === "high" ? 60 : 10);
const MINUTE = 60;
const MAC = "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro)";
const NVIDIA = "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)";
const INTEL = "ANGLE (Intel, Intel(R) UHD Graphics 620)";

for (const [name, card, device, hz, first, settled] of [
  ["a Mac", MAC, {}, 60, "high", "high"],
  ["a Mac with a fast screen", MAC, {}, 120, "high", "high"],
  ["a gaming computer", NVIDIA, {}, 60, "high", "high"],
  ["a laptop with Intel graphics that keeps up", INTEL, {}, 60, "medium", "high"],
  ["the same laptop at 75 Hz", INTEL, {}, 75, "medium", "high"],
  ["the same laptop at 90 Hz", INTEL, {}, 90, "medium", "high"],
  ["the same laptop with a fast screen", INTEL, {}, 120, "medium", "medium"],
  ["a computer with little memory", INTEL, { memory: 4 }, 60, "low", "low"],
  ["a computer with no graphics card", "Google SwiftShader", {}, 60, "low", "low"],
  ["a tablet", "Mali-G78", { touch: true, memory: 8 }, 60, "medium", "medium"],
  ["a tablet with a strong chip", "Apple GPU", { touch: true, memory: 8 }, 60, "medium", "medium"],
]) {
  newPlayer(card, device);
  const v = await visit(hz);
  const start = v.quality.tier;
  v.play(20 * MINUTE, fine);
  v.quality.raiseUnseen();
  ok(start === first && v.quality.tier === settled, `${name} starts on ${first} and settles on ${settled} (${start}, ${v.quality.tier})`);
}

newPlayer(MAC);
let v = await visit();
v.play(9, () => 45);
v.play(MINUTE, fine);
ok(v.quality.tier === "high" && note("levisim.gfx.auto") === "high", "a busy first nine seconds do not lower the level");
for (let i = 0; i < 10; i++) {
  v.play(1, () => 1500);
  v.play(6, fine);
}
ok(v.quality.tier === "high", "loading pauses do not lower the level");
for (let i = 0; i < 10; i++) {
  v.skip(10 * MINUTE);
  v.play(6, fine);
}
ok(v.quality.tier === "high", "a tab in the background does not lower the level");
v.play(5 * MINUTE, () => 60, { active: false });
ok(v.quality.tier === "high", "slow frames behind a menu do not lower the level");
v.play(5 * MINUTE, () => 30, { limit: 30 });
ok(v.quality.tier === "high", "a steady 30 fps under a 30 fps limit is not slow");
v.play(5 * MINUTE, () => 60, { limit: 30 });
ok(v.quality.tier === "low", "falling well short of a 30 fps limit is");

newPlayer(NVIDIA);
v = await visit();
v.play(10 * MINUTE, fine);
v.play(8, slowOnHigh);
ok(v.quality.tier === "high", "eight slow seconds are not enough");
v.play(MINUTE, fine);
v.play(30, slowOnHigh);
ok(v.changes.join() === "medium", "lasting slowness lowers the level by one, also after ten good minutes");
v.play(2 * MINUTE, () => 60);
ok(v.changes.join() === "medium,low", "still slow: one more step, and no further than low");

newPlayer(NVIDIA);
v = await visit();
v.play(MINUTE, () => 1200);
ok(v.quality.tier !== "high", "a picture a second is slow, not a loading pause");

for (const hz of [60, 75, 90, 120, 144]) {
  newPlayer(MAC);
  v = await visit(hz);
  v.play(MINUTE, slowOnHigh);
  v.play(6 * MINUTE, fine);
  ok(v.changes.join() === "medium", `at ${hz} Hz a level earned back waits while the player can see it`);
  v.quality.raiseUnseen();
  ok(v.changes.join() === "medium,high", `at ${hz} Hz it comes when nobody sees it`);
}

newPlayer(INTEL);
v = await visit();
v.play(MINUTE, fine, { limit: 30 });
ok(note("levisim.gfx.auto") === null, "a 30 fps limit says nothing about a better level");
v.play(MINUTE, fine);
ok(v.quality.tier === "high", "so the laptop is judged once the limit is gone");

newPlayer(INTEL);
v = await visit();
v.play(MINUTE, fine, { limit: 30 });
v.play(MINUTE, () => 30);
ok(v.changes.length === 0, "good time under a 30 fps limit does not raise a laptop that is choppy without it");

newPlayer(MAC);
localStorage.setItem("levisim.gfx.auto", "medium");
v = await visit();
cards = 0;
v.play(6 * MINUTE, fine);
v.quality.raiseUnseen();
ok(v.quality.tier === "high", "a strong computer that the version before lowered for good comes back");
ok(cards === 0, "the graphics card is not looked up during play");

newPlayer(MAC);
v = await visit();
v.play(MINUTE, slowOnHigh);
v.play(6 * MINUTE, fine);
ok((await visit()).quality.tier === "high", "a level earned back is there on the next visit");
v.play(MINUTE, () => 60);
v.quality.raiseUnseen();
ok(v.quality.tier === "low" && note("levisim.gfx.auto") === "low", "slowness takes an earned level away again");

newPlayer(MAC);
v = await visit();
v.play(MINUTE, slowOnHigh);
v.play(6 * MINUTE, (_, s) => (s % 60 < 15 ? 60 : 8));
v.quality.raiseUnseen();
ok(!v.changes.includes("high"), "a pace that comes and goes earns nothing back");

newPlayer(NVIDIA);
v = await visit();
for (let i = 0; i < 8 * 60; i++) {
  v.play(MINUTE, slowOnHigh);
  v.quality.raiseUnseen();
}
ok(v.changes.length <= 14, `eight hours on a computer that never manages high: ${v.changes.length} changes`);

newPlayer(INTEL);
v = await visit();
v.play(MINUTE, fine);
v.play(MINUTE, slowOnHigh);
v.play(6 * MINUTE, fine);
v.quality.raiseUnseen();
ok(v.changes.join() === "high,medium,high", "a level reached by itself can be earned back");

newPlayer(INTEL);
localStorage.setItem("levisim.gfx.auto", "medium");
v = await visit();
v.play(30 * MINUTE, fine);
v.quality.raiseUnseen();
ok(v.changes.length === 0, "a returning laptop that settled on medium stays there");

for (const level of ["low", "medium", "high"]) {
  newPlayer(NVIDIA);
  v = await visit();
  v.quality.set(level);
  v.changes.length = 0;
  v.play(5 * MINUTE, () => 60);
  v.play(30 * MINUTE, fine);
  v.quality.raiseUnseen();
  ok(v.changes.length === 0 && (await visit()).quality.tier === level, `a chosen ${level} stays`);
}

newPlayer(MAC);
v = await visit();
v.play(MINUTE, slowOnHigh);
v.play(6 * MINUTE, fine);
v.quality.set("low");
v.quality.raiseUnseen();
ok(v.quality.tier === "low", "a level earned back does not replace the one chosen since");
v.quality.set("auto");
ok(v.quality.tier === "high" && note("levisim.gfx.auto.fails") === null, "choosing Auto starts the judging afresh");

newPlayer(MAC, { search: "?lowgfx" });
v = await visit();
v.play(20 * MINUTE, fine);
ok(v.quality.tier === "low" && note("levisim.gfx.auto") === null, "a device held to low writes nothing for later visits");

process.exit(bad ? 1 : 0);
