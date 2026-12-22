import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export { driveActionOf } from "./src/ui/touchModes.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { driveActionOf } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
for (const [label, want] of [
  ["<b>E</b>: Get out", "exit"],
  ["<b>E</b>: Get out (landed)", "exit"],
  ["<b>E</b>: Bail out (63 km/h!)", "bail"],
  ["<b>E</b>: Jump out (at 41 km/h!)", "bail"],
  ["<b>E</b>: Get out · <b>Hold E</b>: Start the Run of the day", "context"],
  ["<b>E</b>: Crawl out", "context"],
  ["<b>E</b>: Abandon the vehicle", "context"],
  ["<b>Hold E</b>: Open the gate", "context"],
  ["", "none"],
]) {
  const got = driveActionOf(label);
  console.log(`${got === want ? "PASS" : "FAIL"} "${label}" is ${got}`);
  if (got !== want) failed++;
}
if (failed) process.exit(1);
console.log("ALL OK");
