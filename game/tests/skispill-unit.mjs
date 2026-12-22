import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { skisPillShown, skisPillLabel } from "./src/ui/skisPill.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { skisPillShown, skisPillLabel } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
ok(skisPillShown("walk", "Skis on", false), "walking with skis on snow shows the pill");
ok(skisPillShown("walk", "XC skis on", false), "XC skis too");
ok(skisPillShown("walk", "Snowboard on", false), "snowboard too");
ok(!skisPillShown("walk", "Butt-slide", false), "no pill for the butt slide while walking");
ok(!skisPillShown("walk", "", false), "no pill without a label");
ok(!skisPillShown("walk", "Skis on", true), "no pill when E already says it");
ok(skisPillShown("ski", "Skis off", false), "skiing keeps the pill");
ok(!skisPillShown("walk", "Skis on", false, "gun") && !skisPillShown("ski", "Skis off", false, "gun"), "no pill beside a drawn gun");
ok(!skisPillShown("walk", "Skis on", false, "mount") && !skisPillShown("walk", "Skis on", false, "husky"), "no pill on a reindeer or a husky sled");
ok(!skisPillShown("drive", "Skis on", false), "not while driving");
ok(skisPillShown("drive", "Reindeer!", false), "driving shows the reindeer button");
ok(!skisPillShown("drive", "Skis off", false) && !skisPillShown("drive", "", false), "a passenger gets no button");
ok(skisPillLabel(true, "", "") === "Skis off", "skiing fast still labels the pill Skis off");
ok(
  skisPillLabel(true, "", "Snowboard off") === "Board off" && skisPillLabel(false, "Snowboard on", "") === "Board on",
  "a snowboard has its own label, short enough for the round button",
);
ok(skisPillLabel(false, "Get up", "Skis off") === "Get up", "the live label wins");
ok(skisPillLabel(false, "", "Skis off") === "", "no label on a sled or while walking");
process.exit(failed ? 1 : 0);
