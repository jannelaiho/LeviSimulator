import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { RideCard } from "./src/airport/rideCard.ts"; export { sceneTaken } from "./src/cutscene/holdSkip.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
  logLevel: "silent",
});

const classes = () => {
  const on = new Set();
  return {
    add: (...c) => c.forEach((x) => on.add(x)),
    remove: (...c) => c.forEach((x) => on.delete(x)),
    contains: (c) => on.has(c),
    toggle: (c, want = !on.has(c)) => (want ? on.add(c) : on.delete(c), want),
  };
};
const el = () => ({
  style: {},
  classList: classes(),
  append() {},
  appendChild() {},
  remove() {},
  addEventListener() {},
  setAttribute() {},
  querySelector: () => el(),
});
const listeners = {};
globalThis.window = globalThis;
globalThis.addEventListener = (t, fn) => (listeners[t] ??= []).push(fn);
globalThis.removeEventListener = () => {};
globalThis.location = { search: "" };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.matchMedia = () => ({ matches: false });
const html = el();
globalThis.document = {
  documentElement: html,
  head: el(),
  body: el(),
  getElementById: () => null,
  createElement: el,
  querySelector: () => null,
  addEventListener() {},
};

const { RideCard, sceneTaken } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

let playing = true;
let state = {};
let tick;
let frame;
let prompt;
const ctx = {
  app: el(),
  playing: () => playing,
  state: () => state,
  onTick: (_phase, fn) => (tick = fn),
  onFrame: (_phase, fn) => (frame = fn),
  onPromptOverride: (fn) => (prompt = fn),
  onDispose() {},
};
const card = new RideCard(ctx, 450);

const reaches = (type) => {
  let through = true;
  const stop = () => (through = false);
  for (const fn of listeners[type]) fn({ type, key: "e", preventDefault() {}, stopPropagation: stop });
  return through;
};
const walks = () => {
  const input = { forward: 1, right: 1, jump: true };
  tick({ input });
  return input.forward !== 0 || input.jump;
};
const free = () => !sceneTaken() && prompt() === null && !html.classList.contains("cutscene") && walks() && ["keydown", "touchstart", "click"].every(reaches);

ok(free(), "before the ride is picked the screen and the keys are the player's");
card.show(state, "Airport bus");
frame();
ok(sceneTaken(), "the card counts as a scene, so the touch buttons and messages wait");
ok(prompt() === "", "the prompt line is empty under the card");
ok(html.classList.contains("cutscene"), "everything beside the card is hidden");
ok(!["keydown", "touchstart", "click"].some(reaches), "no key or tap gets past the card");
ok(!walks(), "a key held since the hall does not walk the player off");
card.hide();
ok(free(), "all of it is back when the card goes");

card.show(state, "Airport bus");
playing = false;
frame();
playing = true;
ok(free(), "quitting to the title under the card gives everything back");

card.show(state, "Airport bus");
state = {};
frame();
ok(free(), "so does changing character");

if (failed) process.exit(1);
console.log("ridecard-unit: ok");
