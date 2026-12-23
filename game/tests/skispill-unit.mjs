import { build } from "./helpers/build.mjs";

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
ok(skisPillShown("walk", "Skis on", "skisOn", false), "walking with skis on snow shows the pill");
ok(skisPillShown("walk", "XC skis on", "skisOn", false), "XC skis too");
ok(skisPillShown("walk", "Snowboard on", "skisOn", false), "snowboard too");
ok(!skisPillShown("walk", "Butt-slide", null, false), "no pill for the butt slide while walking");
ok(!skisPillShown("walk", "", null, false), "no pill without a label");
ok(!skisPillShown("walk", "Skis on", "skisOn", true), "no pill when E already says it");
ok(skisPillShown("ski", "Skis off", "skisOff", false), "skiing keeps the pill");
ok(!skisPillShown("walk", "Skis on", "skisOn", false, "gun") && !skisPillShown("ski", "Skis off", "skisOff", false, "gun"), "no pill beside a drawn gun");
ok(
  !skisPillShown("walk", "Skis on", "skisOn", false, "mount") && !skisPillShown("walk", "Skis on", "skisOn", false, "husky"),
  "no pill on a reindeer or a husky sled",
);
ok(!skisPillShown("drive", "Skis on", "skisOn", false), "not while driving");
ok(!skisPillShown("drive", "Reindeer!", null, false), "driving has no button there at all");
ok(skisPillLabel(true, "", "") === "Skis off", "skiing fast still labels the pill Skis off");
ok(
  skisPillLabel(true, "", "Snowboard off") === "Board off" && skisPillLabel(false, "Snowboard on", "") === "Board on",
  "a snowboard has its own label, short enough for the round button",
);
ok(skisPillLabel(false, "Get up", "Skis off") === "Get up", "the live label wins");
ok(skisPillLabel(false, "", "Skis off") === "", "no label on a sled or while walking");
process.exit(failed ? 1 : 0);
