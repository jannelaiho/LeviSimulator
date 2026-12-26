import { anything, element, loadFeature } from "./helpers/featureCtx.mjs";

const { M } = await loadFeature(`export { TouchControls } from "./src/ui/touch.ts"; export { FrameLoop } from "./src/boot/frame.ts";`);

let failed = 0;
const ok = (good, what) => {
  console.log(`${good ? "PASS" : "FAIL"} ${what}`);
  if (!good) failed++;
};

const made = [];
function page(tag) {
  const classes = new Set();
  const listeners = {};
  const el = element(tag);
  const own = {
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, on = !classes.has(c)) => (on ? classes.add(c) : classes.delete(c), on),
    },
    dataset: {},
    querySelectorAll: (sel) => (sel === ".dn" ? made.filter((e) => e.classList.contains("dn")) : []),
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 844, bottom: 390, width: 844, height: 390 }),
    addEventListener: (type, run) => (listeners[type] ??= []).push(run),
    fire: (type, touch) => {
      const e = { type, cancelable: true, preventDefault() {}, stopPropagation() {}, changedTouches: [touch], touches: [touch] };
      for (const run of listeners[type] ?? []) run(e);
    },
  };
  const it = new Proxy(el, {
    get: (t, k) => (k === "className" ? [...classes].join(" ") : k in own ? own[k] : t[k]),
    set: (t, k, v) => {
      if (k === "className") {
        classes.clear();
        for (const c of String(v).split(" ")) if (c) classes.add(c);
      } else t[k] = v;
      return true;
    },
  });
  made.push(it);
  return it;
}

const keys = [];
document.createElement = page;
document.documentElement = page("html");
document.querySelectorAll = () => [];
document.getElementById = () => null;
document.dispatchEvent = (e) => keys.push(`${e.type} ${e.code}`);
globalThis.HTMLInputElement = class {};
globalThis.MutationObserver = class {
  observe() {}
  takeRecords() {
    return [];
  }
};
globalThis.KeyboardEvent = class {
  constructor(type, init) {
    Object.assign(this, { type, code: init.code });
  }
};

const run = { playing: true, state: anything() };
const controls = { stick: null, lock() {}, unlock() {}, dropCharge() {}, mouseDX: 0, mouseDY: 0, wheel: 0 };
const canvas = page("canvas");
const touch = new M.TouchControls({
  controls,
  canvas,
  ctx: () => ({ playing: run.playing, overlay: false, wheel: false, game: null, e: "", q: "", gun: false, mode: "walk" }),
  toTitle: () => (run.playing = false),
});
const root = made.find((e) => e.classList.contains("tc"));
const jump = made.find((e) => e.classList.contains("tc-jump"));
const shown = () => root.classList.contains("on");

const hud = { hudT: 0, prompt: { text: () => "" }, phone: {} };
const g = anything({ run, touch, controls, choice: anything({ isOpen: false }), map: { isOpen: false } });
const frames = (n) => {
  for (let i = 0; i < n; i++) M.FrameLoop.prototype.updateHud.call(Object.assign(hud, { g }), 0.06, { pisteId: "" });
};
const at = (x, y) => ({ identifier: 1, clientX: x, clientY: y, radiusX: 5, radiusY: 5 });

frames(3);
ok(shown(), "the controls show while playing");
canvas.fire("touchstart", at(150, 280));
canvas.fire("touchmove", at(150, 240));
ok(controls.stick?.y > 0.5, "a finger pushes the stick");
jump.fire("touchstart", at(800, 350));
ok(keys.join() === "keydown Space", `Jump is held (${keys})`);

run.playing = false;
frames(1);
ok(!shown(), "going back to the title takes the controls away at once");
ok(!controls.stick, "the stick is let go");
ok(keys.join() === "keydown Space,keyup Space" && !jump.classList.contains("dn"), `Jump is let go (${keys})`);
canvas.fire("touchstart", at(150, 280));
canvas.fire("touchmove", at(150, 240));
ok(!controls.stick, "a finger on the title does not push the stick");

run.playing = true;
frames(3);
ok(shown() && !controls.stick && keys.length === 2, "playing on brings them back with nothing held");
canvas.fire("touchstart", at(150, 280));
canvas.fire("touchmove", at(150, 240));
ok(controls.stick?.y > 0.5, "the stick works again");

process.exit(failed ? 1 : 0);
