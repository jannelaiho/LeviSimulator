import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { CaptionOnce, skisPillShown, skisPillLabel, rackCaption, stowLabel } from "./src/ui/skisPill.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { CaptionOnce, skisPillShown, skisPillLabel, rackCaption, stowLabel } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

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
ok(stowLabel("skis", "put skis away", false, false, "foot") === "put skis away", "on a street the place above Jump puts the skis away");
ok(stowLabel("down", "", false, false, "foot") === "put down", "a held thing is put down there");
ok(stowLabel("down", "", true, false, "foot") === "", "the skis button keeps its place on snow");
ok(stowLabel("skis", "put skis away", false, true, "foot") === "", "gone in a fight, where KICK stands there");
ok(stowLabel("down", "", false, false, "mount") === "" && stowLabel("down", "", false, false, "gun") === "", "only on foot");
ok(stowLabel(null, "put skis away", false, false, "foot") === "", "nothing to put away, no button");
const frames = (c, label, from, to, inSight = true) => {
  for (let t = from; t <= to; t += 50) c.set(label, t, inSight);
};
const cap = new CaptionOnce(6000);
frames(cap, "put skis away", 1000, 6900);
ok(!cap.read(), "the words stay for their 6 seconds");
frames(cap, "put skis away", 6950, 7100);
frames(cap, "", 7150, 7300);
frames(cap, "put skis away", 7350, 7400);
ok(cap.read(), "and once read they stay away");
const quick = new CaptionOnce(6000);
frames(quick, "put skis away", 1000, 3000);
frames(quick, "", 3050, 20000);
frames(quick, "put down", 20050, 20100);
ok(!quick.read(), "words tapped away early do not use up the next ones' time");
frames(quick, "put down", 40000, 41000);
ok(!quick.read(), "time without frames (a menu, another app) does not count");
frames(quick, "put down", 41050, 60000, false);
ok(!quick.read(), "nor does time out of sight");
frames(quick, "put skis away", 60050, 60200);
ok(!quick.settled(60200) && quick.settled(60600), "a double tap does not do what the button turned into");
ok(rackCaption("stash skis in the rack", true) === "Hold: stash skis in the rack", "beside a rack the skis button says what holding it does");
ok(rackCaption("stash skis in the rack", false) === "" && rackCaption("put skis away", true) === "", "not without the button, nor away from a rack");
process.exit(failed ? 1 : 0);
