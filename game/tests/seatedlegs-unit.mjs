import { readFileSync } from "node:fs";
import { installBody } from "./helpers/body.mjs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export { makeLayout } from "./src/interiors/layout.ts";
export { cabinLayout } from "./src/cabins/layout.ts";
export { hutLayout } from "./src/hut/layout.ts";
export { airportLayout } from "./src/airport/layout.ts";
export { InteriorLife, sitForward, sitOn } from "./src/interiors/life.ts";
export { buildInterior } from "./src/interiors/build.ts";
export { newPose, SHIN, THIGH } from "./src/npc/rig.ts";
export { FARM, HIP_X, newArmFrame, newBodyFrame, placeArm, placeBody, placeRoot } from "./src/npc/skeleton.ts";
export * as THREE from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);
const { Vector3, Euler, Matrix4 } = M.THREE;
const { venues } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));

let bad = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
  if (!cond) bad++;
};

const rooms = venues.map(({ id, kind, name }) => M.makeLayout({ id, kind, name, area: 200 }));
rooms.push(...["meetroom", "meetroom-panodraama"].map((id) => M.makeLayout({ id, kind: "shop", name: id, area: 0 })));
rooms.push(M.cabinLayout("c1", "Cabin", []), M.hutLayout(9, false), M.airportLayout());

const pose = M.newPose();
const body = M.newBodyFrame();
const arm = M.newArmFrame();

/** Hip, knee and ankle of one leg, and the wrist of the arm on that side, of somebody sitting on a seat. */
function limbs(seat, i, scale, t, left) {
  M.sitOn(pose, t, i, seat, false, { scale, stoop: 0 });
  const forward = M.sitForward(seat.type);
  M.placeRoot(body.root, seat.x - Math.sin(seat.yaw) * forward, seat.feet ?? 0, seat.z - Math.cos(seat.yaw) * forward, seat.yaw, pose, scale);
  M.placeBody(body, pose, 0);
  M.placeArm(arm, body.torso, pose, left, 1);
  const side = left ? -1 : 1;
  const hip = left ? pose.hipL : pose.hipR;
  const knee = left ? pose.kneeL : pose.kneeR;
  const thigh = new Matrix4().makeRotationFromEuler(new Euler(hip, 0, side * (left ? pose.legOutL : pose.legOutR), "ZXY"));
  thigh.setPosition(side * M.HIP_X, 0, 0).premultiply(body.pelvis);
  const shin = new Matrix4().makeRotationX(-knee).setPosition(0, -M.THIGH, 0).premultiply(thigh);
  return {
    hip: new Vector3().setFromMatrixPosition(thigh),
    knee: new Vector3().setFromMatrixPosition(shin),
    ankle: new Vector3(0, -M.SHIN, 0).applyMatrix4(shin),
    wrist: new Vector3(0, -M.FARM, 0).applyMatrix4(arm.fore),
  };
}

const UP = new Vector3(0, 1, 0);
const ray = new M.THREE.Raycaster();
const doubleSided = new M.THREE.MeshBasicMaterial({ side: M.THREE.DoubleSide });
const each = (seats, see) => {
  for (const [i, seat] of seats.entries()) {
    if (seat.type === "bed") continue;
    for (const scale of [0.88, 0.9, 1, 1.1]) for (const t of [0, 2, 4]) for (const left of [true, false]) see(seat, i, scale, limbs(seat, i, scale, t, left));
  }
};

/** The corners of every solid triangle of a room, three by three. */
function triangles(root) {
  const corners = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || o.name !== "interior-solid") return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const at = geo.getAttribute("position");
    for (let k = 0; k < at.count; k++) corners.push(new Vector3().fromBufferAttribute(at, k).applyMatrix4(o.matrixWorld));
  });
  return corners;
}

const BOOT_TOE = 0.23;
const BOOT_HEEL = 0.1;
const BOOT_HALF_WIDTH = 0.06;
const REACH = 1;
const box = new M.THREE.Box3();
function around(corners, seat) {
  const near = [];
  const zone = new M.THREE.Box3(new Vector3(seat.x - REACH, -1, seat.z - REACH), new Vector3(seat.x + REACH, seat.y + REACH, seat.z + REACH));
  for (let k = 0; k < corners.length; k += 3) {
    const three = corners.slice(k, k + 3);
    if (box.setFromPoints(three).intersectsBox(zone)) near.push(...three);
  }
  return new M.THREE.Mesh(new M.THREE.BufferGeometry().setFromPoints(near), doubleSided);
}

for (const lay of rooms) {
  const { root, dispose } = M.buildInterior(lay);
  const corners = triangles(root);
  const wood = lay.seats.map((seat) => around(corners, seat));
  const hits = (i, from, dir, far) => {
    ray.set(from, dir);
    ray.far = far;
    return ray.intersectObject(wood[i], false);
  };
  const inside = new Set();
  const stubbed = new Map();
  const kicked = new Map();
  each(lay.seats, (seat, i, scale, { knee, ankle }) => {
    const name = `${seat.type} ${i} at size ${scale}`;
    const shin = ankle.clone().sub(knee);
    const through = hits(i, knee, shin.clone().normalize(), shin.length()).length > 0;
    const under = hits(i, knee, UP, 1).some((h) => h.point.y < seat.y + 0.03);
    if (through || under) inside.add(name);
    const ahead = new Vector3(-Math.sin(seat.yaw), 0, -Math.cos(seat.yaw));
    const across = new Vector3(ahead.z, 0, -ahead.x);
    const reach = (deepest, sole, dir, boot) => {
      const hit = hits(i, sole, dir, boot * scale)[0];
      if (hit) deepest.set(name, Math.max(deepest.get(name) ?? 0, boot * scale - hit.distance));
    };
    for (const side of [-1, 0, 1]) {
      const sole = ankle.clone().addScaledVector(across, side * BOOT_HALF_WIDTH * scale);
      sole.y = ankle.y - 0.04 * scale;
      reach(stubbed, sole, ahead, BOOT_TOE);
      reach(kicked, sole, ahead.clone().negate(), BOOT_HEEL);
    }
  });
  ok(corners.length > 0 && !inside.size, `${lay.name}: nobody's legs go through what they sit on (${[...inside].slice(0, 4).join("; ")})`);
  const deepest = (boots) => [...boots].map(([name, deep]) => `${name}, ${(deep * 100).toFixed(1)} cm`);
  const toes = deepest(stubbed);
  ok(!toes.length, `${lay.name}: nobody's toes go into the furniture in front of them (${toes.slice(0, 4).join("; ")})`);
  const heels = deepest(kicked);
  ok(!heels.length, `${lay.name}: nobody's heels go into what they sit on (${heels.slice(0, 4).join("; ")})`);
  const close = lay.seats.flatMap((a, i) => lay.seats.slice(i + 1).filter((b) => Math.hypot(a.x - b.x, a.z - b.z) < 0.4));
  ok(!close.length, `${lay.name}: no two seats are in the same place`);
  ok(
    lay.spots.every((s) => s.seat === undefined || s.act === "sit" || s.act === "sauna"),
    `${lay.name}: whoever has a seat sits on it`,
  );
  dispose();
}

{
  const cabin = rooms.find((l) => l.name === "Cabin");
  const stove = cabin.points.find((p) => p.kind === "kiuas");
  ok(
    cabin.seats.some((s) => s.lauteet !== undefined && Math.hypot(s.x - stove.x, s.z - stove.z) < stove.r),
    "a player can throw löyly from the cabin's sauna bench",
  );
}

const BENT = 0;
const PROPPED = 2;
const saunas = rooms.filter((l) => l.seats.some((s) => s.lauteet !== undefined));
ok(saunas.length >= 2, "the public sauna and the cabins have sauna benches");
for (const lay of saunas) {
  const seats = lay.seats.filter((s) => s.lauteet !== undefined);
  ok(new Set(seats.map((s) => s.lauteet)).size === 3, `${lay.name}: people sit in different ways in the heat`);
  const inAir = new Set();
  let foot = 0;
  each(seats, (seat, _i, scale, { hip, knee, ankle, wrist }) => {
    const lap = new M.THREE.Line3(hip, knee).closestPointToPoint(wrist, true, new Vector3()).distanceTo(wrist);
    const besideHip = Math.hypot(wrist.x - hip.x, wrist.z - hip.z) < 0.45 * scale;
    const onBench = seat.lauteet === PROPPED && besideHip && Math.abs(wrist.y - seat.y) < 0.12;
    const onLegs = wrist.y > seat.y && lap < (seat.lauteet === BENT ? 0.3 : 0.17) * scale;
    if (!onBench && !onLegs) inAir.add(`way ${seat.lauteet} at size ${scale}`);
    foot = Math.max(foot, Math.abs(ankle.y - (seat.feet ?? 0) - 0.08 * scale));
  });
  ok(!inAir.size, `${lay.name}: hands rest on the legs, past the knees or on the bench (${[...inAir].join("; ")})`);
  ok(foot < 0.05, `${lay.name}: feet stand on the floor or the lower bench (${foot.toFixed(2)} m off)`);
}

{
  const lay = rooms.find((l) => l.kind === "sauna");
  const knots = lay.points.find((p) => p.kind === "knots");
  ok(
    lay.seats.every((s) => Math.hypot(s.x - knots.x, s.z - knots.z) > knots.r),
    "E still stands a player up from the benches, and does not offer the knots",
  );
  const life = new M.InteriorLife();
  life.setLayout(lay);
  life.setHour(19);
  life.update(40, 0);
  const seated = life.active.filter((n) => n.spot.act === "sauna");
  ok(seated.length > 2 && seated.every((n) => n.dy === (lay.seats[n.spot.seat].feet ?? 0)), "guests are drawn standing on what their feet rest on");
}

process.exit(bad ? 1 : 0);
