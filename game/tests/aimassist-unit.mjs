// Node unit checks for the gun aim assist (src/player/aimAssist.ts): cone width and which body it pulls to.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/player/aimAssist.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const A = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const c = (ang, animal = false) => ({ ang, animal });

ok(A.assistCone(0) === A.ASSIST_HIP && A.assistCone(1) === A.ASSIST_AIMED, "cone is wide at the hip and narrow shouldered");
ok(A.assistCone(0.5) < A.assistCone(0) && A.assistCone(0.5) > A.assistCone(1), "cone narrows smoothly");
ok(A.assistCone(-3) === A.ASSIST_HIP && A.assistCone(9) === A.ASSIST_AIMED, "aim is clamped");
ok(A.pickAssist([], 0.1) === -1, "nothing to pull to");
ok(A.pickAssist([c(0.2)], 0.14) === -1, "outside the cone is ignored");
ok(A.pickAssist([c(0.1)], 0.14) === 0, "a body 6 degrees off is pulled to from the hip");
ok(A.pickAssist([c(0.1)], A.assistCone(1)) === -1, "the same body is not pulled to when shouldered");
ok(A.pickAssist([c(0.1), c(0.05), c(0.09)], 0.14) === 1, "the nearest to the reticle wins");
ok(A.pickAssist([c(0.02), c(0.1, true)], 0.14) === 1, "an animal in the cone beats a nearer person");
ok(A.pickAssist([c(0.1, true), c(0.05, true), c(0.01)], 0.14) === 1, "the nearer of two animals wins");

console.log(failed ? `SOME FAILED (${failed})` : "ALL OK");
if (failed) process.exit(1);
