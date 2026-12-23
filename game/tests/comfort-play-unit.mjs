import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const load = async (contents) => {
  const out = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    nodePaths: [`${root}/node_modules`],
    loader: { ".css": "empty", ".woff2": "empty", ".png": "empty", ".webp": "empty" },
    define: { "import.meta.env.DEV": "false", "import.meta.env.VITE_FLAGS": '""' },
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};

let bad = 0;
const check = (ok, msg) => {
  if (!ok) bad++;
  console.log(ok ? "PASS" : "FAIL", msg);
};

const page = new EventTarget();
globalThis.window = page;
globalThis.location = { search: "", hostname: "localhost" };
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = Object.assign(new EventTarget(), {
  documentElement: { classList: { toggle: () => {} } },
  head: {},
  styleSheets: [],
});
globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
};
class Rule {
  constructor(selectorText, sizes) {
    this.selectorText = selectorText;
    this.style = {
      getPropertyValue: (p) => sizes[p] ?? "",
      getPropertyPriority: () => "",
      *[Symbol.iterator]() {
        yield* Object.keys(sizes);
      },
    };
  }
}
globalThis.HTMLElement = class {};
globalThis.HTMLInputElement = class {};
globalThis.CSSStyleRule = Rule;

const m = await load(`
  export { prefs, setPrefs } from "./src/ui/prefs.ts";
  export { Controls } from "./src/player/controls.ts";
  export { mountBigText } from "./src/comfort/bigText.ts";
  export { default as keepGoing } from "./src/comfort/keepGoing.feature.ts";
  export { default as soundWords } from "./src/comfort/soundWords.feature.ts";
  export { subtitles } from "./src/ui/subtitles.ts";
  export { audio } from "./src/audio/index.ts";
  export { FireworksShow } from "./src/season/fireworks.ts";
  export { midnightShow, FINALE_S, SHOW_S } from "./src/season/newYear.ts";
  export { IceFishing } from "../places/levi/content/minigames/iceFishing.ts";
  export { PerspectiveCamera } from "three";
`);

m.audio.start = () => {};
m.subtitles.drop = () => {};

const controls = new m.Controls(Object.assign(new EventTarget(), {}));
const key = (type, code) => page.dispatchEvent(Object.assign(new Event(type), { code, key: code }));
const tap = (code) => (key("keydown", code), key("keyup", code));
const forward = () => controls.sample(0, {}).forward;
tap("KeyW");
check(forward() === 0, "a tap on W does not walk on by default");
m.setPrefs({ keepGoing: true });
tap("KeyW");
check(forward() === 1, "with the setting the player walks on after W is let go");
tap("KeyW");
check(forward() === 0, "and stands after the next press");

const ticks = [];
m.keepGoing.mount({ controls, onTick: (_, f) => ticks.push(f) });
const state = { player: { mode: "walk" }, blackout: null };
const tick = () => ticks.forEach((f) => f({ state }));
tick();
tap("KeyW");
tick();
check(forward() === 1, "nothing stops a walk that goes on");
state.player.mode = "lift";
tick();
check(forward() === 0, "a seat in a lift does");
tap("KeyW");
state.blackout = {};
tick();
check(forward() === 0, "and so does passing out");
tap("KeyW");
controls.enabled = false;
controls.enabled = true;
check(forward() === 0, "and so does a menu");

const rules = [new Rule(".toast", { "font-size": "14px" }), new Rule(".tc-btn", { "font-size": "12px" }), new Rule(".x", { color: "red" })];
const sheet = {
  cssRules: [...rules],
  insertRule(text, i) {
    this.cssRules.splice(i, 0, { text });
  },
  deleteRule(i) {
    if (i < 0) throw new Error("no such rule");
    this.cssRules.splice(i, 1);
  },
};
document.styleSheets.push(sheet);
m.mountBigText();
m.setPrefs({ bigText: true });
check(
  sheet.cssRules.length === 4 && sheet.cssRules[1].text === ".toast{font-size:18px}",
  "bigger text adds a rule after each one with a small size, not for touch buttons",
);
m.setPrefs({ bigText: false });
check(sheet.cssRules.length === 3 && sheet.cssRules.every((r, i) => r === rules[i]), "and leaves nothing behind when it is off again");

const rod = { phase: "reel", reeling: false };
const reel = (down) => (m.IceFishing.prototype.key.call(rod, "Space", down), rod.reeling);
check(reel(true) && !reel(false), "a fish is reeled in while the key is held");
m.setPrefs({ holdToggle: true });
check(reel(true) && reel(false) && !reel(true), "with toggled holds one press starts and the next one stops");

{
  const random = Math.random;
  const hook = (toggle) => {
    m.setPrefs({ holdToggle: toggle });
    let line = "";
    Math.random = () => 0.5;
    const rod2 = { c: { getState: () => ({}) }, giantOdds: 1, giantKg: () => 15, pickSpecies: () => "hauki", depth: 5, say: (t) => (line = t) };
    m.IceFishing.prototype.strike.call(rod2);
    Math.random = random;
    return line;
  };
  check(/HUGE.*Hold to reel/.test(hook(false)) && /HUGE.*Press to reel/.test(hook(true)), "a giant fish says how to reel it in, in the way that was chosen");
}

let said = [];
let room = true;
m.subtitles.offer = (text) => (room ? (said.push(text), { ttl: 1 }) : null);
let frame;
const car = { x: 0, z: 30, yaw: 0, v: 10 };
m.soundWords.mount({
  camera: new m.PerspectiveCamera(),
  npcs: { traffic: { activeTrafficCars: (out) => ((out.length = 0), out.push(car), out) } },
  onFrame: (_, f) => (frame = f),
  onDispose: () => {},
});
const heard = (name, pos, pitch = 1, ref = 5) => {
  said = [];
  m.audio.heard(name, pos, ref, pitch);
  return said[0];
};
check(heard("horn", { x: 0, y: 0, z: 20 }) === undefined, "sounds are not written out by default");
m.setPrefs({ subtitles: "sounds" });
check(heard("horn", { x: 0, y: 0, z: 20 }) === "[Horn, behind you]", "with the setting they are, with their side");
check(heard("horn", { x: 0, y: 0, z: 90 }) === undefined && heard("horn", { x: 0, y: 0, z: 90 }, 1, 20) !== undefined, "only as far as they carry");
check(heard("groan", { x: 0, y: 0, z: 9 }, 0.38) === "[An animal growls, behind you]", "a bear growls and does not groan");
check(heard("herdBell", null) === "[A reindeer bell]" && heard("groan", null) === undefined, "a bell from nowhere is told, the player's own groan is not");

const step = () => {
  said = [];
  frame({ dt: 0.6, paused: false, state: { player: { mode: "walk" }, interior: null } });
  return said[0];
};
room = false;
step();
room = true;
check(step() === "[A vehicle is coming, behind you]", "a car from behind is told as soon as there is room for the line");
check(step() === undefined, "and then not again at once");

const MIDNIGHT = 1440;
const show = m.midnightShow(1, { main: [[0, 0]], far: [], village: [] });
const cam = new m.PerspectiveCamera();
cam.position.set(0, 2, 60);
const DT = 1 / 60;
const worst = (gated) => {
  const fw = new m.FireworksShow(() => 0, true);
  if (!gated) fw.flashes.pass = () => true;
  const due = show.map((l) => ({ ...l, at: (l.t - MIDNIGHT) / 0.5 })).filter((l) => l.at >= m.FINALE_S);
  const rises = [];
  let last = 0;
  let next = 0;
  for (let t = m.FINALE_S; t < m.SHOW_S + 5; t += DT) {
    while (next < due.length && due[next].at <= t) fw.launch(due[next++], 0, cam.position);
    fw.update(DT, cam, 720);
    const now = fw.flash.r + fw.flash.g + fw.flash.b;
    if (now > last + 0.02) rises.push(t);
    last = now;
  }
  return Math.max(0, ...rises.map((a) => rises.filter((b) => b >= a && b < a + 1).length));
};
const [free, kept] = [worst(false), worst(true)];
check(free > 3 && kept >= 1 && kept <= 3, `the New Year finale lights the snow ${kept} times in the worst second, ${free} without the limit`);
m.setPrefs({ calm: "on" });
check(worst(true) === 0, "and not at all with calmer motion");

process.exit(bad ? 1 : 0);
