// Node unit checks for the oriented-box push-out shared by the police vans, snowmobiles and prop vehicles.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { boxPush } from "./src/npc/boxPush.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { boxPush } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const near = (a, b) => Math.abs(a - b) < 1e-9;

// a van at the origin facing -z (yaw 0): front is -z, right is +x
const VAN = [1.0, 2.5, 2.5];
let p = { x: 0.2, z: 0, vx: 0, vz: 0 };
ok(boxPush(p, 0, 0, 0, VAN, 0.35) === true && near(p.x, 1.35) && near(p.z, 0), `a point inside the side is pushed out sideways (${p.x}, ${p.z})`);
p = { x: 0, z: -2.5, vx: 0, vz: 3 };
ok(
  boxPush(p, 0, 0, 0, VAN, 0.35) === true && near(p.z, -2.85) && p.vz === 0,
  `a point at the nose is pushed forward and loses its speed into the box (${p.z}, ${p.vz})`,
);
p = { x: 3, z: 0 };
ok(boxPush(p, 0, 0, 0, VAN, 0.35) === false && p.x === 3, "a point clear of the box is left alone");
p = { x: 0.2, z: 0 };
ok(boxPush(p, 0, 0, 0, VAN, 0.35, 0, 0.1) === false && p.x === 0.2, "a point beyond the reach is skipped");
p = { x: 0.5, z: -2.2 };
ok(boxPush(p, 0, 0, 0, VAN, 0.35, 1) === true && p.z < -2.8 && p.x > 0.5, `a moving box slides the point off its nose (${p.x}, ${p.z})`);
p = { x: 0.5, z: -2.2 };
boxPush(p, 0, 0, 0, VAN, 0.35, 0);
ok(near(p.x, 0.5), "a standing box does not slide it");
// the footprint's centre is offset when front and back differ
p = { x: 0, z: 1.9 };
ok(boxPush(p, 0, 0, 0, [1, 3, 1], 0.1) === false, "the box is shifted by half the front-back difference (nothing behind a short tail)");
process.exit(failed ? 1 : 0);
