import { build } from "./helpers/build.mjs";

const frames = new Map();
let nextId = 1;
globalThis.requestAnimationFrame = (f) => (frames.set(nextId, f), nextId++);
globalThis.cancelAnimationFrame = (id) => frames.delete(id);
const frame = () => {
  const due = [...frames.values()];
  frames.clear();
  for (const f of due) f(0);
};

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/profiles/oncePerFrame.ts";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { OncePerFrame } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let draws = 0;
const picture = new OncePerFrame(() => draws++);
frame();
ok(draws === 0, "nothing is drawn before it is asked for");
for (let i = 0; i < 40; i++) picture.ask();
frame();
ok(draws === 1, "many changes in one frame draw one picture");
for (let i = 0; i < 10; i++) frame();
ok(draws === 1 && frames.size === 0, "nothing is drawn or waiting between changes");
picture.ask();
frame();
ok(draws === 2, "the next change draws again");
picture.ask();
picture.cancel();
frame();
ok(draws === 2, "a closed creator draws nothing");
picture.ask();
frame();
ok(draws === 3, "it works again when the creator is reopened");

process.exit(bad ? 1 : 0);
