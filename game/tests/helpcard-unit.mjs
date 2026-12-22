import { build } from "esbuild";
import fs from "node:fs";

const out = await build({
  stdin: { contents: `export * from "./src/ui/helpCard.ts"; export { namesKey } from "./src/ui/touchTexts.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { helpCard, namesKey } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
const texts = (html) =>
  html
    .split(/<[^>]*>/)
    .map((t) => t.trim())
    .filter(Boolean);
const touch = helpCard(true);
const named = texts(touch).filter(namesKey);
ok(!named.length && !touch.includes("<kbd"), `the touch card names no keyboard key (${named.join(" | ") || "none"})`);
for (const row of ["Left thumb", "Action button", "Hands", "Menu", "Tap to close"]) ok(texts(touch).includes(row), `the touch card has "${row}"`);
const desktop = helpCard(false);
ok(desktop.includes("<kbd>E</kbd>") && desktop.includes("Backspace") && !desktop.includes("Left thumb"), "the desktop card lists the keys");
for (const k of ["Esc", "J", "L", "N", "R"]) ok(desktop.includes(`<span class="k"><kbd>${k}</kbd></span>`), `the desktop card lists ${k}`);
ok(/overlay\(parent, "help", helpCard\(TOUCH\)\)/.test(fs.readFileSync("src/ui/screens.ts", "utf8")), "the Controls card is made for the device it is on");
if (failed) process.exit(1);
console.log("ALL OK");
