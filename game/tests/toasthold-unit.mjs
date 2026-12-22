import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { Hud } from "./src/ui/hud.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env.DEV": "false" },
});
const { installBrowserStubs } = await import("./helpers/browser.mjs");
installBrowserStubs();
const { Hud } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const shown = [];
const hud = Object.assign(Object.create(Hud.prototype), { held: null, queue: [], cur: null, show: (t) => shown.push(t.text) });
const heard = [];
const toast = hud.toast.bind(hud);
hud.toast = (t) => {
  heard.push(t.text);
  toast(t);
};
hud.holdToasts(true);
hud.toast({ text: "Beamed", kind: "good" });
hud.toast({ text: "Teleported", kind: "info" });
ok(!shown.length, "a message sent behind the loading screen waits");
hud.holdToasts(false);
ok(shown.join() === "Beamed,Teleported", "the messages come, in order, when the loading screen goes");
ok(heard.join() === "Beamed,Teleported", "a listener wrapped round toast hears each message once");
hud.toast({ text: "Next", kind: "info" });
ok(shown.at(-1) === "Next", "later messages come at once");

process.exit(failed ? 1 : 0);
