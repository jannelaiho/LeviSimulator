import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/ui/touchIcons.ts"; export { iconFor } from "./src/ui/touch.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  nodePaths: [`${process.cwd()}/node_modules`],
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { BTN_ICON, setPicture, iconFor } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
ok(iconFor("Write in the guest book") === "eye", "the free guest book shows no coin");
ok(iconFor("Book a table") === "buy" && iconFor("Rent skis") === "buy", "what costs money still does");

const b = { ariaLabel: null, innerHTML: "" };
setPicture(b, "skisOn", "Skis on");
ok(b.ariaLabel === "Skis on" && b.innerHTML.includes(BTN_ICON.skisOn), "a small button shows a picture and keeps its name for screen readers");
setPicture(b, "skisOff", "Skis off");
ok(b.innerHTML.includes(BTN_ICON.skisOff) && BTN_ICON.skisOff !== BTN_ICON.skisOn, "taking the skis off has a picture of its own");
b.innerHTML = "kept";
setPicture(b, "skisOff", "Skis off");
ok(b.innerHTML === "kept", "the same name draws nothing again");
process.exit(failed ? 1 : 0);
