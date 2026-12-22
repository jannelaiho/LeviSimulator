import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/cutscene/holdSkip.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const H = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const events = [];
globalThis.window = { addEventListener: (t) => events.push(t), removeEventListener: () => {} };
globalThis.document = { getElementById: () => ({}), createElement: () => ({}), head: { append() {} } };

let on = false;
ok(H.filmPlaying() === false, "no film plays before one is bound");
const bound = H.bindHoldSkip(
  { append() {} },
  () => on,
  () => on,
  () => {},
);
ok(H.filmPlaying() === false, "a bound film that is not running is not playing");
on = true;
ok(H.filmPlaying() === true, "a running film is playing");
bound.dispose();
ok(H.filmPlaying() === false, "a disposed film is no longer playing");

if (failed) process.exit(1);
console.log("filmplaying-unit: ok");
