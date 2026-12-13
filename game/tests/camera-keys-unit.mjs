// Node unit checks for the phone camera's keys on Controls: while it is up the arrow keys turn instead of walk, WASD still walks,
// and held() sees a key even when input is switched off (the camera drives the turn from it).
import { build } from "esbuild";

const handlers = {};
globalThis.window = { addEventListener: (t, f) => (handlers[t] = f) };
globalThis.document = { addEventListener() {}, pointerLockElement: null };
globalThis.location = { search: "" };
globalThis.HTMLElement = class {};
globalThis.HTMLInputElement = class {};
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
const canvas = { addEventListener() {} };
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
if (failed) process.exit(1);
console.log("ALL OK");
