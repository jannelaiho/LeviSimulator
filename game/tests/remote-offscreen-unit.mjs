import { build } from "esbuild";

const noop = () => {};
const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : k in t ? t[k] : noop), set: (t, k, v) => ((t[k] = v), true) });
globalThis.window = globalThis;
globalThis.document = {
  createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx }),
  addEventListener: noop,
  documentElement: { classList: { add: noop } },
};
Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null, setItem: noop }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };
const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { RemotePlayers } from "./src/net/remotes.ts"; export { F, MODES } from "./src/net/protocol.ts"; export * as THREE from "three";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

const { THREE } = M;
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0 };
const scene = new THREE.Scene();
const remotes = new M.RemotePlayers(scene, world);
const look = { jacket: 0xff0000, pants: 0x0000ff, hat: 0, skin: 0xffccaa, gear: 0xffffff, scale: 1 };
let r = remotes.add(2, "x", look);
const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 3000);
cam.position.set(0, 2, 0);
cam.lookAt(0, 2, -1);
cam.updateMatrixWorld(true);
const batch = remotes.batch;
const drawnAt = (x, z) => {
  r = remotes.add(2, "x", look);
  const t = performance.now();
  const e = [2, 0, Math.round(x * 100), 0, Math.round(z * 100), 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  for (const dt of [1200, 900, 600]) remotes.ingest(t - dt, [e], 1);
  remotes.update(0.016, 1, cam, 12, false);
  return batch.drawn;
};
ok(drawnAt(0, -120) === 1, "a remote in front of the camera is drawn");
ok(drawnAt(0, 120) === 0, "a remote behind the camera is not added to the batch");
ok(drawnAt(0, -20) === 1, "a remote within shadow range in front is drawn");
ok(drawnAt(0, 20) === 1, "a remote within shadow range behind the camera is still drawn");
drawnAt(0, 120);
ok(r.head.y > 1 && r.head.distanceTo(new THREE.Vector3(0, 1.5, 120)) < 1, "an off-screen remote still has its head placed for the name tag");

const F_GROUNDED = M.F.grounded;
const roof = {
  id: 1,
  x: 0,
  z: -10,
  c: 1,
  s: 0,
  hw: 4,
  hd: 4,
  circle: false,
  base: 0,
  h: 5,
  ck: 6,
  poly: [-4, -14, 4, -14, 4, -6, -4, -6],
  pitch: 0.5,
  rise: 2,
};
const post = { id: 2, x: 20, z: -10, c: 1, s: 0, hw: 0.3, hd: 0.3, circle: false, base: 0, h: 2.5, ck: 7 };
world.climbShapes = (_x, _z, _r, out) => ((out[0] = roof), (out[1] = post), 2);
const feetAt = (mode, x, y, z) => {
  r = remotes.add(2, "x", look);
  const t = performance.now();
  const e = [2, 0, x * 100, y * 100, z * 100, 0, M.MODES.indexOf(mode), 0, 0, F_GROUNDED, 0, 0, 0, 0, ""];
  for (const dt of [1200, 900, 600]) remotes.ingest(t - dt, [e], 1);
  remotes.update(0.016, 1, cam, 12, false);
  return r.held.y;
};
const near = (a, b) => Math.abs(a - b) < 0.35;
for (const mode of ["ski", "walk"]) {
  ok(near(feetAt(mode, 0, 7, -10), 7), `${mode}: someone on the ridge of a roof is drawn on it`);
  ok(near(feetAt(mode, 0, 5, -6.1), 5), `${mode}: and at its eaves`);
  ok(near(feetAt(mode, 0, 2, -10), 0), `${mode}: a height below the roof still means the ground`);
  ok(near(feetAt(mode, 10, 2, -10), 0), `${mode}: as it does in the open`);
  ok(near(feetAt(mode, 20, 2.5, -10), 0), `${mode}: and by a wall nobody can stand on`);
}
process.exit(bad ? 1 : 0);
