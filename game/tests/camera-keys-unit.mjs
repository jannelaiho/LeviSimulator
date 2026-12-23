import { build } from "./helpers/build.mjs";

const handlers = {};
const early = {};
globalThis.window = { addEventListener: (t, f, capture) => ((capture ? early : handlers)[t] = f) };
globalThis.document = { addEventListener() {}, pointerLockElement: null };
globalThis.location = { search: "" };
globalThis.HTMLElement = class {};
globalThis.HTMLInputElement = class extends HTMLElement {
  tagName = "INPUT";
  type = "text";
};
globalThis.localStorage = { getItem: () => null };
const out = await build({
  stdin: { contents: `export { Controls } from "./src/player/controls.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { Controls } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
let asked = 0;
const canvas = { addEventListener() {}, requestPointerLock: () => void asked++ };
const c = new Controls(canvas);
const down = (code) => handlers.keydown({ code, repeat: false, target: null, preventDefault() {} });
const inp = () => c.sample(0, { forward: 0, right: 0, run: false, jump: false, camYaw: 0 });

down("ArrowUp");
ok(inp().forward === 1, "the arrow keys walk by default");
c.arrowLook = true;
ok(inp().forward === 0, "with arrowLook the arrow keys no longer walk");
down("KeyW");
ok(inp().forward === 1, "W still walks with arrowLook on");
c.enabled = false;
ok(c.held("ArrowUp") && !c.down("ArrowUp"), "held() sees a key while input is off");

c.mouseNeeded = () => true;
c.lock();
ok(asked === 0, "the mouse stays free while something on the screen needs it");
c.mouseNeeded = () => false;
c.lock();
ok(asked === 1, "and is taken once nothing does");

const browserGets = (key, { type = "keydown", ...more } = {}) => {
  let gets = true;
  early[type]({ code: "", key, target: null, preventDefault: () => (gets = false), ...more });
  return gets;
};
for (const key of ["/", "'"]) {
  ok(!browserGets(key), `${key} does not open Firefox's search bar over the game`);
  ok(browserGets(key, { target: new HTMLInputElement() }), `${key} can be typed in a text field`);
}
ok(browserGets("Alt"), "Alt opens the browser's menu while the mouse is free");
document.pointerLockElement = canvas;
ok(!browserGets("Alt") && !browserGets("Alt", { type: "keyup" }), "Alt does nothing while the game holds the mouse");
ok(browserGets("/", { ctrlKey: true }) && browserGets("'", { metaKey: true }), "Ctrl and Cmd with those keys stay the browser's");
ok(browserGets("F5") && browserGets("r", { ctrlKey: true }), "the browser keeps its other keys");
if (failed) process.exit(1);
console.log("ALL OK");
