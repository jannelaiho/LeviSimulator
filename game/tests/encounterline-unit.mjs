// Node unit checks for the live-encounter HUD line: which one is named and how the text reads.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/encounterline/pick.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { pickNearest, timeLeft, lineText } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const l = [
  { title: "far", x: 500, z: 0, left: NaN },
  { title: "nowhere", x: NaN, z: 0, left: 5 },
  { title: "near", x: 10, z: 0, left: 90 },
];
ok(pickNearest(l, 3, 0, 0) === 2, "the nearest encounter is picked");
ok(pickNearest(l, 2, 0, 0) === 0, "one with a place beats one without");
ok(pickNearest(l, 0, 0, 0) === -1, "none live gives -1");
ok(pickNearest([l[1]], 1, 0, 0) === 0, "a place-less one is still named when alone");
ok(timeLeft(NaN) === "" && timeLeft(0) === "", "no time shown when unknown or over");
ok(timeLeft(119.7) === "2 h" && timeLeft(42.2) === "43 min" && timeLeft(90) === "1 h 30 min" && timeLeft(120) === "2 h", "time reads in min and h");
ok(lineText("Moose on the road", 90, 2) === "Moose on the road · 1 h 30 min +2", "text carries time and +N");
ok(lineText("Giant pike", NaN, 0) === "Giant pike", "bare title when nothing else is known");
process.exit(bad ? 1 : 0);
