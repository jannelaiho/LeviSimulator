import { readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const W = ROOT + "public/world/";

const noop = () => {};
globalThis.window = globalThis;
globalThis.document = {
  createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => new Proxy({}, { get: () => () => ({ addColorStop: noop }), set: () => true }) }),
  addEventListener: noop,
};
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };

const out = await build({
  stdin: {
    contents: `
export { Heightfield } from "./src/world/terrain.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Lifts, stationBuildingIds } from "./src/world/lifts.ts";
export { slopeUnderCover } from "./src/world/stationCover.ts";
export { liftSpeed } from "./src/sim/physics.ts";
export { CameraRig } from "./src/player/cameraRig.ts";
export * as THREE from "three";
`,
    resolveDir: ROOT,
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

const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
const hb = readFileSync(W + meta.heightFile);
const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
const f = JSON.parse(readFileSync(W + "features.json", "utf8"));
const crowding = M.stationBuildingIds(f);
f.buildings = f.buildings.filter((b) => !crowding.has(b.id));
const lifts = new M.Lifts(hf, f, new M.GlowMap(meta.size / 2, 8), []);
const heightAt = (x, z) => Math.max(hf.heightAt(x, z), lifts.deckAt(x, z));
const cover = (...a) => M.slopeUnderCover(lifts.covers, ...a);

const mesh = new THREE.Group();
lifts.group.traverse((o) => {
  if (o.name !== "lift-stations" && o.name !== "gondoli-stations") return;
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (let i = 0; i < o.count; i++) {
    const m = new THREE.Mesh(o.geometry, mat);
    o.getMatrixAt(i, m.matrixWorld);
    m.matrixWorldAutoUpdate = false;
    mesh.add(m);
  }
});
ok(mesh.children.length === 16 && lifts.covers.length === 16, `the map has 16 roofed stations (${mesh.children.length}, ${lifts.covers.length})`);

const ray = new THREE.Raycaster();
const toward = new THREE.Vector3();
/** Whether a roof or a wheel stands between the camera and the player's head. The posts are thin and pass by. */
function hidden(cam, head) {
  toward.copy(head).sub(cam.position);
  ray.far = toward.length();
  ray.set(cam.position, toward.normalize());
  for (const m of mesh.children) {
    const e = m.matrixWorld.elements;
    if (Math.hypot(e[12] - head.x, e[14] - head.z) > 40) continue;
    const c = lifts.covers.find((k) => Math.hypot(k.x - e[12], k.z - e[14]) < 0.1);
    if (ray.intersectObject(m, false).some((h) => h.point.y > c.wheel - 0.05 && Math.abs((h.point.x - c.x) * c.dz - (h.point.z - c.z) * c.dx) < c.side - 0.6))
      return true;
  }
  return false;
}

const TICK = 1 / 60;
const PAST_TOP_M = 6;
const QUEUE_M = 9;

/** The first and the last seconds of a ride, and standing before and after, as the simulation moves the player. */
function ride(lift, { dist = 6, pitch = 0.3, turned = 0, fps = 60, phase = 0 }) {
  const pts = lifts.path(lift);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = cum.at(-1);
  const speed = M.liftSpeed(lift.type);
  const cam = new THREE.PerspectiveCamera(65, 2, 0.3, 9000);
  const rig = new M.CameraRig(cam);
  const p = { mode: "walk", yaw: 0, speed: 0, grounded: true, butt: false, airTime: 0, vy: 0, vx: 0, vz: 0, steer: 0 };
  const head = new THREE.Vector3();
  const before = new THREE.Vector3();
  const look = new THREE.Vector3();
  const lookBefore = new THREE.Vector3();
  const found = { hidden: 0, step: 0, turn: 0 };
  let t = 0;
  let cut = true;
  const draw = (x, y, z) => {
    rig.update(x, y, z, p, { dx: 0, dy: 0, wheel: 0 }, 1 / fps, (t += 1 / fps), 0, heightAt, () => false, p.yaw, undefined, cover);
    cam.updateMatrixWorld();
    cam.getWorldDirection(look);
    if (!cut) {
      found.step = Math.max(found.step, cam.position.distanceTo(before));
      found.turn = Math.max(found.turn, (look.angleTo(lookBefore) * 180) / Math.PI);
      if (hidden(cam, head.set(x, y + 1.5, z))) found.hidden += 1 / fps;
    }
    cut = false;
    before.copy(cam.position);
    lookBefore.copy(look);
  };
  // the game draws the player between the last two ticks
  let ahead = phase / fps;
  const last = new THREE.Vector3(NaN);
  const now = new THREE.Vector3();
  const shown = new THREE.Vector3();
  const frame = (x, y, z) => {
    if (Number.isNaN(last.x)) last.set(x, y, z);
    now.set(x, y, z);
    for (; ahead < TICK; ahead += 1 / fps) {
      shown.lerpVectors(last, now, ahead / TICK);
      draw(shown.x, shown.y, shown.z);
    }
    ahead -= TICK;
    last.copy(now);
  };
  const stand = (from, to, past, seconds) => {
    const l = Math.hypot(to.x - from.x, to.z - from.z);
    const x = to.x + ((to.x - from.x) / l) * past,
      z = to.z + ((to.z - from.z) / l) * past;
    p.mode = "walk";
    for (let i = 0; i < seconds * 60; i++) frame(x, heightAt(x, z), z);
  };
  const riding = (s, end) => {
    p.mode = "lift";
    for (let i = 0; s < end; s += speed * TICK) {
      while (cum[i + 1] < s) i++;
      const k = (s - cum[i]) / (cum[i + 1] - cum[i]);
      const at = pts[i].clone().lerp(pts[i + 1], k);
      p.yaw = Math.atan2(-(pts[i + 1].x - pts[i].x), -(pts[i + 1].z - pts[i].z));
      frame(at.x, Math.max(heightAt(at.x, at.z) + 0.5, at.y - 2.5), at.z);
    }
  };
  p.yaw = Math.atan2(-(pts[1].x - pts[0].x), -(pts[1].z - pts[0].z));
  Object.assign(rig, { yaw: p.yaw + turned, dist, pitch });
  if (turned) rig.autoFollow = false;
  stand(pts[1], pts[0], QUEUE_M, 1);
  riding(0, 45);
  const bottom = { ...found };
  Object.assign(found, { hidden: 0, step: 0, turn: 0 });
  rig.snap();
  cut = true;
  last.set(NaN, 0, 0);
  p.mode = "lift";
  riding(total - 45, total);
  stand(pts.at(-2), pts.at(-1), PAST_TOP_M, 3);
  return { bottom, top: found };
}

const roofed = f.lifts.filter((l) => (l.type === "chair_lift" || l.type === "gondola") && l.points.length > 1);
ok(roofed.length === 8, `eight lifts have roofed stations (${roofed.length})`);
// With the camera high, the roof is in the way for a moment as the player steps under it into the chair.
for (const [name, view, seen] of [
  ["the usual view", {}, 0],
  ["zoomed close", { dist: 2.5 }, 0],
  ["zoomed out", { dist: 14 }, 0.4],
  ["looking level", { pitch: 0 }, 0],
  ["looking down", { pitch: 0.8 }, 0.5],
  ["looking straight down", { pitch: 1.3 }, 0.7],
  ["30 pictures a second", { fps: 30, phase: 0.2 }, 0],
  ["50 pictures a second", { fps: 50, phase: 0.4 }, 0],
  ["60 pictures a second, half a tick late", { phase: 0.5 }, 0],
  ["60 pictures a second, nearly a tick late", { phase: 0.9 }, 0],
  ["144 pictures a second", { fps: 144, phase: 0.3 }, 0],
  ["looking from the side", { turned: 1.2 }, 0],
]) {
  const lost = [],
    jumps = [];
  for (const l of roofed)
    for (const [end, r] of Object.entries(ride(l, view))) {
      if (r.hidden > seen) lost.push(`${l.name} ${end} ${r.hidden.toFixed(2)} s`);
      if (r.step > 0.45 * Math.max(1, 60 / (view.fps ?? 60)) || r.turn > 3) jumps.push(`${l.name} ${end} ${r.step.toFixed(2)} m, ${r.turn.toFixed(1)} degrees`);
    }
  ok(!lost.length, `${name}: no roof or wheel hides the rider${lost.length ? `: ${lost.join(", ")}` : ""}`);
  ok(!jumps.length, `${name}: the camera moves without a jump${jumps.length ? `: ${jumps.join(", ")}` : ""}`);
}
for (const [name, before] of [
  ["boarding with a raised gun", 1],
  ["raising a gun just after boarding", 0],
]) {
  const view = (start) => {
    const rig = new M.CameraRig(new THREE.PerspectiveCamera(65, 2, 0.3, 9000));
    const p = { mode: "walk", yaw: 0, speed: 0, grounded: true, butt: false, airTime: 0, vy: 0, vx: 0, vz: 0, steer: 0 };
    return Array.from({ length: 180 }, (_, i) => {
      if (i === 60) p.mode = "lift";
      rig.aim = i < 70 ? before : i < 75 ? 1 : Math.max(0, rig.aim - 0.1);
      rig.update(
        0,
        0,
        i < 60 ? start : i < 61 ? start / 2 : 0,
        p,
        { dx: 0, dy: 0, wheel: 0 },
        TICK,
        i * TICK,
        0,
        () => 0,
        () => false,
      );
      return rig.camera.position.z;
    });
  };
  const still = view(0);
  const off = Math.max(...view(QUEUE_M).map((z, i) => (i < 75 ? 0 : Math.abs(z - still[i]))));
  ok(off < 0.5, `${name}: the camera does not swing away again when the gun comes down (${off.toFixed(2)} m)`);
}
process.exit(bad ? 1 : 0);
