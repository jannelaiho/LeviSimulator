// Node unit checks for the idle queue and the snowbank raster that runs in slices: a sliced build must end up
// identical to one built in a single go, and flushIdle must finish whatever is waiting.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { runIdle, flushIdle, idleWaiting } from "./src/idle.ts";
export { SnowBankField } from "./src/world/snowBanks.ts";
import * as THREE from "three"; export { THREE };`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
globalThis.window = globalThis;
const { runIdle, flushIdle, idleWaiting, SnowBankField, THREE } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

// a job that needs three calls, then one that needs one
const order = [];
let calls = 0;
runIdle(() => {
  order.push("a" + ++calls);
  return calls >= 3;
});
runIdle(() => void order.push("b"));
ok(idleWaiting() === 2, "two jobs wait");
flushIdle();
ok(idleWaiting() === 0 && order.join() === "a1,a2,a3,b", `flush runs jobs in order to the end (${order.join()})`);

await new Promise((r) => setTimeout(r, 30));
let ran = false;
runIdle(() => {
  ran = true;
});
await new Promise((r) => setTimeout(r, 30));
ok(ran && idleWaiting() === 0, "a job runs by itself in a later slice");

// banks: a fan of triangles standing 0.5 m above flat ground
const hf = { heightAt: () => 0 };
const mesh = () => {
  const pos = [];
  for (let i = 0; i < 400; i++) {
    const x = (i % 20) * 3,
      z = Math.floor(i / 20) * 3;
    pos.push(x, 0.5, z, x + 2, 0.5, z, x, 0.5, z + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(g);
  m.name = "snowbanks";
  const root = new THREE.Group();
  root.add(m);
  return root;
};
const whole = new SnowBankField(hf, [mesh()]);
whole.build(Infinity);
const sliced = new SnowBankField(hf, [mesh()]);
let slices = 0;
// zero-length slices: each call does the least it may (one batch of 256 triangles)
let probe = 0;
while (!sliced.build(0)) {
  slices++;
  probe += sliced.depthAt(40, 40);
}
ok(whole.finished && sliced.finished, "both fields finish");
ok(slices > 1, `the sliced build took several calls (${slices})`);
ok(whole.tris === sliced.tris && whole.tileCount === sliced.tileCount, "same triangles and tiles");
let same = true;
for (let x = -2; x < 62; x += 0.37) for (let z = -2; z < 62; z += 0.41) if (whole.depthAt(x, z) !== sliced.depthAt(x, z)) same = false;
ok(same, "depthAt agrees everywhere");
ok(Math.abs(sliced.depthAt(0.5, 0.4) - 0.5) < 0.02, "depth reads 0.5 m on a bank");
console.log(failed ? `SOME FAILED (${failed})` : "ALL OK");
if (failed) process.exit(1);
