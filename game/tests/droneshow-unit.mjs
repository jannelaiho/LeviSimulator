import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/droneShow/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const p = [0, 0];
let inside = true;
for (let shape = 0; shape < M.SHAPES; shape++)
  for (let k = 0; k < M.DRONES; k++) {
    M.shapePoint(shape, k, M.DRONES, p);
    if (!(Math.abs(p[0]) <= 1.001 && Math.abs(p[1]) <= 1.001)) inside = false;
  }
ok(inside, "every formation point stays inside the unit square");

const drop = { sx: 0, sy: 60, sz: 0, lx: 100, lz: 0, ground: 10 };
const o = [0, 0, 0];
ok(M.rogueAt(1, drop, o) === "formation" && o[1] === 60, "the drone stays in the formation until the glitch");
ok(M.rogueAt(M.GLITCH_S + 0.01, drop, o) === "fall" && o[1] > 55, "it starts its fall at the formation height");
M.rogueAt(M.GLITCH_S + M.FALL_S - 0.001, drop, o);
ok(Math.hypot(o[0] - 100, o[2]) < 0.5 && o[1] < 12, "it arrives at the landing point");
ok(M.rogueAt(M.GLITCH_S + M.FALL_S + 1, drop, o) === "limp" && Math.abs(o[1] - 11.2) < 0.4, "it hovers low for the catch window");
ok(M.rogueAt(M.GLITCH_S + M.FALL_S + M.LIMP_S + 1, drop, o) === "wreck" && o[1] < 10.5, "it crashes if nobody catches it");
let mono = true;
let last = 1e9;
for (let t = M.GLITCH_S; t < M.GLITCH_S + M.FALL_S; t += 0.5) {
  M.rogueAt(t, drop, o);
  if (o[1] > last + 1e-6) mono = false;
  last = o[1];
}
ok(mono, "it never climbs while falling");
ok(M.payout("sell", false) > M.payout("return", false), "selling pays more than returning");
ok(M.payout("sell", true) < M.payout("sell", false) && M.payout("return", true) < M.payout("return", false), "a wreck pays less than a whole drone");
ok(M.LAND_MIN > M.TRIGGER_R && M.LAND_MAX > M.LAND_MIN, "the landing is further out than the trigger ring");
ok(M.LINES.sold(100).includes("100") && M.LINES.returned(80).includes("80"), "the payout lines name the amount");

process.exit(bad ? 1 : 0);
