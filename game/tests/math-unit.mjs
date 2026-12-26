import { build } from "./helpers/build.mjs";

const load = async (entry) => {
  const out = await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "node" });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
};
const M = await load("src/math.ts");
const C = await load("src/net/checks.ts");

let fail = 0;
const ok = (c, m) => {
  if (!c) {
    fail++;
    console.log("FAIL", m);
  }
};
const near = (a, b) => Math.abs(a - b) < 1e-9;

ok(M.clamp(-1, 0, 5) === 0 && M.clamp(9, 0, 5) === 5 && M.clamp(3, 0, 5) === 3, "clamp");
ok(M.clamp01(-2) === 0 && M.clamp01(2) === 1 && M.clamp01(0.25) === 0.25, "clamp01");
ok(M.pickAt([1, 2, 3], 0) === 1 && M.pickAt([1, 2, 3], 1) === 3, "pickAt stays inside the list");
ok([1, 2].includes(M.pick([1, 2])), "pick");
ok(M.smooth01(-1) === 0 && M.smooth01(2) === 1 && M.smooth01(0.5) === 0.5 && M.smooth01(0.25) === 0.15625, "smooth01");
ok(M.smoothstep(2, 4, 3) === 0.5 && M.smoothstep(4, 2, 5) === 0 && M.smoothstep(4, 2, 1) === 1, "smoothstep, also with the edges reversed");
ok(near(M.angleDiff(3, -3), Math.PI * 2 - 6) && near(M.angleDiff(-3, 3), 6 - Math.PI * 2), "angleDiff takes the short way");
ok(M.angleDiff(0, Math.PI) === Math.PI && M.angleDiff(0, -Math.PI) === -Math.PI, "angleDiff keeps the side at half a turn");
ok(near(M.wrapAngle(7), 7 - Math.PI * 2), "wrapAngle");
ok(C.isInt(3, 0, 3) && !C.isInt(4, 0, 3) && !C.isInt(1.5, 0, 3) && !C.isInt("1", 0, 3) && !C.isInt(NaN, 0, 3), "isInt");

console.log(fail ? `math-unit: ${fail} failed` : "math-unit: ok");
process.exit(fail ? 1 : 0);
