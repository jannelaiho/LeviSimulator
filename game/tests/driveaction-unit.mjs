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
for (const [prompt, kind, want] of [
  ["<b>E</b>: Off you go", "leave", "exit"],
  ["<b>E</b>: Off you go", "bail", "bail"],
  ["<b>E</b>: Off you go · <b>Hold E</b>: Start the Run of the day", "leave", "context"],
  ["<b>E</b>: Off you go · <b>Hold E</b>: Start the Run of the day", "bail", "context"],
  ["<b>E</b>: Get out", null, "context"],
  ["<b>E</b>: Off you go", "danger", "context"],
  ["<b>Hold E</b>: Open the gate", null, "context"],
  ["", "leave", "none"],
  ["", null, "none"],
]) {
  const got = driveActionOf(prompt, kind);
  console.log(`${got === want ? "PASS" : "FAIL"} "${prompt}" as ${kind} is ${got}`);
  if (got !== want) failed++;
}
if (failed) process.exit(1);
console.log("ALL OK");
