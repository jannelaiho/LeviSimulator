import { build } from "esbuild";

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
  ["Get out", "exit"],
  ["<b>E</b>: Get out", "exit"],
  ["<b>E</b> Get out · <b>Hold E</b>: Brush the snow off", "exit"],
  ["Get out (landed)", "exit"],
  ["Bail out (63 km/h!)", "exit"],
  ["Jump out (at 41 km/h!)", "exit"],
  ["<b>E</b>: Crawl out", "context"],
  ["Abandon the vehicle", "context"],
  ["Open the gate", "context"],
  ["", "none"],
]) {
  const got = driveActionOf(label);
  console.log(`${got === want ? "PASS" : "FAIL"} "${label}" is ${got}`);
  if (got !== want) failed++;
}
if (failed) process.exit(1);
console.log("ALL OK");
