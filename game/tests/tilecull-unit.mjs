import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export { TileCull } from "./src/world/tileCull.ts"; export * as THREE from "three";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { THREE, TileCull } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const SIZE = 4096;
const SEG = 128;
const makeGeo = () => new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2);
const triKey = (a, b, c) => [a, b, c].sort((x, y) => x - y).join(",");
const drawn = (geo) => {
  const idx = geo.index.array;
  const set = new Set();
  for (let i = 0; i < geo.drawRange.count; i += 3) set.add(triKey(idx[i], idx[i + 1], idx[i + 2]));
  return set;
};

const geo = makeGeo();
const original = new Set();
for (let i = 0; i < geo.index.count; i += 3) original.add(triKey(geo.index.array[i], geo.index.array[i + 1], geo.index.array[i + 2]));
const total = original.size;
const cull = new TileCull(geo, SEG + 1, { tileQuads: 16 });
ok(geo.drawRange.count === geo.index.count - 0 || geo.drawRange.count === total * 3, "starts by drawing every triangle");
ok(drawn(geo).size === total && [...drawn(geo)].every((k) => original.has(k)), "the first index is the original set of triangles");

const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 8000);
const pos = geo.getAttribute("position");
const hidden = (geoNow) => {
  const idx = geoNow.index.array;
  const shown = drawn(geoNow);
  const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  let wrong = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < idx.length; i += 3) {
    const k = triKey(idx[i], idx[i + 1], idx[i + 2]);
    if (shown.has(k)) continue;
    for (const v of [idx[i], idx[i + 1], idx[i + 2]]) if (f.containsPoint(p.fromBufferAttribute(pos, v))) wrong++;
  }
  return wrong;
};
const place = (x, y, z, yaw, pitch = 0) => {
  cam.position.set(x, y, z);
  cam.rotation.set(pitch, yaw, 0, "YXZ");
  cam.updateMatrixWorld(true);
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
};

place(100, 6, 200, 0, -0.1);
cull.update(cam);
const ahead = drawn(geo).size;
ok(ahead < total * 0.6, `looking north draws under 60% of the triangles (${ahead} of ${total})`);
ok(hidden(geo) === 0, "no culled triangle has a vertex inside the view frustum");

place(100, 6, 200, Math.PI * 0.5, -0.1);
cull.update(cam);
ok(hidden(geo) === 0 && drawn(geo).size < total * 0.6, "turning west redraws the other side with nothing missing");

place(100, 6, 200, Math.PI * 0.5 + 0.05, -0.1);
const before = geo.drawRange.count;
cull.update(cam);
ok(geo.drawRange.count === before, "a small turn does not rebuild");

place(-1500, 20, -1500, Math.PI * 1.25, -0.05);
cull.update(cam);
ok(hidden(geo) === 0, "a move across the map with a turn keeps everything in view");

place(0, 300, 0, 0, -1.3);
cull.update(cam);
ok(drawn(geo).size === total, "looking steeply down draws everything");

place(0, 6, 0, 0, 0);
cull.update(new THREE.OrthographicCamera(-10, 10, 10, -10));
ok(drawn(geo).size === total, "a camera that is not a perspective one draws everything");

{
  const g2 = makeGeo();
  const tc = new TileCull(g2, SEG + 1, { tileQuads: 16 });
  place(0, 90, 0, 0, -0.05);
  tc.update(cam);
  const flat = g2.drawRange.count;
  place(0, 90, 0, 0, -0.65);
  tc.update(cam);
  ok(g2.drawRange.count !== flat, "tipping the camera down without turning rebuilds the tile list");
}

{
  const hill = makeGeo();
  const hp = hill.getAttribute("position");
  for (let i = 0; i < hp.count; i++) hp.setY(i, Math.max(0, hp.getZ(i) * -0.4 + hp.getX(i) * 0.1));
  const hc = new TileCull(hill, SEG + 1, { tileQuads: 16 });
  let wrong = 0;
  for (const [yaw, pitch] of [
    [0, 0.6],
    [0.4, 0.55],
    [-0.5, 0.65],
    [2.2, 0.5],
    [3.5, 0.6],
  ]) {
    place(-300, 60, 700, yaw, pitch);
    hc.update(cam);
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const shown = drawn(hill);
    const idx = hill.index.array;
    const p = new THREE.Vector3();
    for (let i = 0; i < idx.length; i += 3)
      if (!shown.has(triKey(idx[i], idx[i + 1], idx[i + 2])))
        for (const v of [idx[i], idx[i + 1], idx[i + 2]]) if (f.containsPoint(p.fromBufferAttribute(hp, v))) wrong++;
  }
  ok(wrong === 0, "looking up a steep slope at 30 to 40 degrees, nothing inside the view is culled");
}

const follow = new THREE.PlaneGeometry(200, 200, 200, 200).rotateX(-Math.PI / 2);
const fc = new TileCull(follow, 201, { tileQuads: 20, follow: true, nearExtra: 30 });
cam.fov = 50;
cam.updateProjectionMatrix();
place(5000, 6, -3000, 0, -0.1);
fc.update(cam);
ok(follow.drawRange.count < follow.index.count && follow.drawRange.count > 0, "a camera-following grid is trimmed behind the camera too");
const fp = follow.getAttribute("position");
let nearDrawn = false;
const fi = follow.index.array;
for (let i = 0; i < follow.drawRange.count && !nearDrawn; i += 3) if (Math.hypot(fp.getX(fi[i]), fp.getZ(fi[i])) < 10) nearDrawn = true;
ok(nearDrawn, "the part under the camera is always drawn");

process.exit(bad ? 1 : 0);
