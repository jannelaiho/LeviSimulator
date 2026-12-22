import { build } from "./helpers/build.mjs";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

installBrowserStubs();
const listeners = {};
const listen = (name, fn) => {
  listeners[name] = fn;
};
globalThis.addEventListener = listen;
document.addEventListener = listen;

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/render/smoothEdges.ts"; export { MIN_GFX_KEY } from "./src/ui/device.ts"; export { quality } from "./src/render/quality.ts"; export { frameCap } from "./src/render/frameCap.ts"; export { adaptiveQuiet } from "./src/render/adaptiveQuiet.ts"; export { watchContextLoss } from "./src/render/contextLoss.ts";`,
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
const boot = (n) => import("data:text/javascript;base64," + Buffer.from(`${out.outputFiles[0].text}\n//${n}`).toString("base64"));
const M = await boot(0);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const freshVisitor = () => {
  globalThis.localStorage = memStorage();
  window.name = "";
  document.hidden = false;
};
const phoneBoot = () => M.smoothEdgesAtBoot(true, "low");

freshVisitor();
ok(phoneBoot(), "a phone on low graphics starts with smooth edges");
ok(!M.smoothEdgesAtBoot(true, "medium") && !M.smoothEdgesAtBoot(true, "high"), "touch on medium or high leaves it to the post chain");
ok(
  ["low", "medium", "high"].every((t) => M.smoothEdgesAtBoot(false, t)),
  "desktop keeps smooth edges on every tier",
);

M.watchSmoothRun();
listeners.pagehide();
ok(phoneBoot(), "leaving the page normally keeps smooth edges");

M.watchSmoothRun();
document.hidden = true;
listeners.visibilitychange();
ok(phoneBoot(), "a page dropped in the background keeps smooth edges");

freshVisitor();
M.watchSmoothRun();
ok(!phoneBoot(), "a page that died on screen starts without smooth edges");
ok(!phoneBoot(), "and stays without them on later visits");
M.quality.set("low");
ok(phoneBoot(), "picking a graphics setting tries smooth edges again");

freshVisitor();
M.watchSmoothRun();
document.hidden = true;
listeners.visibilitychange();
document.hidden = false;
listeners.visibilitychange();
ok(!phoneBoot(), "a page that came back from the background is watched again");

freshVisitor();
const canvas = { addEventListener: listen };
document.createElement = () => ({ style: {}, append() {} });
document.body.append = () => {};
globalThis.setTimeout = () => 0;
M.watchContextLoss(canvas, () => {});
listeners.webglcontextlost({ preventDefault() {} });
ok(!phoneBoot(), "a lost graphics context starts without smooth edges next time");

freshVisitor();
localStorage.setItem(M.MIN_GFX_KEY, "1");
ok(!phoneBoot(), "a phone already forced to the lightest graphics stays without them");

freshVisitor();
globalThis.localStorage = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("blocked");
  },
  removeItem() {
    throw new Error("blocked");
  },
};
M.watchSmoothRun();
ok(!phoneBoot(), "a page that died on screen is remembered in the tab when storage is blocked");

window.name = "";
const refuse = () => {
  throw new Error("blocked");
};
Object.defineProperty(globalThis, "localStorage", { get: refuse, configurable: true });
const blocked = await boot(1);
ok(
  blocked.quality.setting === "auto" && blocked.frameCap.fps === 60 && blocked.adaptiveQuiet.enabled,
  "blocked storage does not stop the game from starting on automatic graphics",
);
blocked.quality.set("high");
blocked.frameCap.set(30);
blocked.adaptiveQuiet.setEnabled(false);
const reloaded = await boot(2);
ok(
  reloaded.quality.setting === "high" && reloaded.frameCap.fps === 30 && !reloaded.adaptiveQuiet.enabled,
  "picked picture settings outlive a reload with blocked storage",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
