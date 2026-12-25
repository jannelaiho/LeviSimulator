import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { BendyPoles, instancePart } from "./src/world/bendyPoles.ts";
export { keepSkisOut, nearestOnSkis, SKI_END_R } from "./src/sim/skiReach.ts";
export { WorldQueries } from "./src/world/queries.ts";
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
const { BendyPoles, instancePart, keepSkisOut, nearestOnSkis, SKI_END_R, THREE, WorldQueries } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const WALL_Z = -5;
const wall = {
  collide(p, r) {
    if (p.z >= WALL_Z + r) return false;
    p.z = WALL_Z + r;
    return true;
  },
};
const skier = (z, yaw) => ({ x: 0, y: 0, z, yaw, butt: false });
{
  const p = skier(-4.5, 0);
  ok(keepSkisOut(wall, p) && Math.abs(p.z - 1 - WALL_Z) < 1e-6, `skis pointing at a wall stop with the tips at it (${p.z.toFixed(2)})`);
  const back = skier(-4.5, Math.PI);
  ok(keepSkisOut(wall, back) && Math.abs(back.z - 0.82 - WALL_Z) < 1e-6, "and the tails of a skier who backs into it");
  const along = skier(-4.5, Math.PI / 2);
  ok(!keepSkisOut(wall, along) && along.z === -4.5, "a skier alongside the wall is left alone");
}
{
  const at = { x: 0, z: 0 };
  ok(Math.abs(nearestOnSkis(skier(0, 0), 0, -2, at) - 1.25) < 1e-6 && at.z === -0.75, "a pole ahead is measured from the tips");
  ok(Math.abs(nearestOnSkis(skier(0, 0), 0.6, -0.4, at) - 0.6) < 1e-6, "a pole beside is measured from the ski next to it");
  ok(SKI_END_R + 0.75 === 1, "and the tips reach a metre ahead of the foot");
}

const DT = 1 / 60;
const field = () => {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3);
  [0, 4, 40].forEach((x, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 2, 0)));
  const poles = new BendyPoles();
  poles.add(mesh);
  return { mesh, poles, up: (i) => mesh.instanceMatrix.array[i * 16 + 5], m: mesh.instanceMatrix };
};
const cross = (f, speed, y = 2, r = 0.4) => {
  let low = 1;
  let lean = 0;
  for (let z = 6; z > -6; z -= speed * DT) {
    f.poles.pass(0.1, z, 0.1, z - speed * DT, y, r, DT);
    f.poles.step(DT);
    if (f.up(0) < low) {
      low = f.up(0);
      lean = f.m.array[6];
    }
  }
  return { low, lean };
};
{
  const f = field();
  const before = f.m.array.slice();
  const { low, lean } = cross(f, 12);
  ok(low < 0.45, `a skier at 12 m/s lays the pole down (${low.toFixed(2)})`);
  ok(f.m.array[14] === 0 && f.m.array[12] === 0 && lean < 0, "which turns round its foot, the way the skier goes");
  ok(f.up(1) === 1 && f.up(2) === 1, "the poles beside stay up");
  for (let i = 0; i < 240; i++) f.poles.step(DT);
  ok(
    f.m.array.every((v, i) => v === before[i]),
    "and four seconds later it stands exactly as before",
  );
}
{
  const f = field();
  const { low } = cross(f, 1.2);
  ok(low < 0.99 && low > 0.6, `somebody walking only leans it aside (${low.toFixed(2)})`);
  ok(cross(field(), 12, 6).low === 1, "nobody in the air above it touches it");
  const g = field();
  g.poles.pass(0, 30, 0, -30, 2, 0.4, DT);
  g.poles.step(DT);
  ok(g.up(0) === 1, "nor somebody who was moved across the map");
}
{
  const f = field();
  for (let i = 0; i < 200; i++) {
    f.poles.pass(0, 0.1, 0, -0.1, 2, 0.4, DT);
    f.poles.step(DT);
  }
  ok(f.m.updateRanges.length === 1, `an undrawn pole asks for one upload, not one a frame (${f.m.updateRanges.length})`);
}

{
  const f = field();
  const seen = f.m.array.slice();
  const upload = () => {
    for (const { start, count } of f.m.updateRanges) seen.set(f.m.array.subarray(start, start + count), start);
    f.m.clearUpdateRanges();
  };
  f.poles.pass(0.1, 0.1, 0.1, -0.1, 2, 0.4, DT);
  for (let i = 0; i < 6; i++) f.poles.step(DT);
  upload();
  const bent = seen[5];
  for (let i = 0; i < 300; i++) f.poles.step(DT);
  f.poles.pass(4.1, 0.1, 4.1, -0.1, 2, 0.4, DT);
  for (let i = 0; i < 6; i++) f.poles.step(DT);
  upload();
  ok(bent < 1 && seen[5] === 1 && seen[21] < 1, "a pole that rose unseen is drawn upright, whatever was bent meanwhile");
}
{
  const fence = { collide: (p, r) => (Math.abs(p.z) < r ? ((p.z = p.z < 0 ? -r : r), true) : false) };
  const p = skier(0.6, 0);
  keepSkisOut(fence, p);
  ok(p.z >= 0.6, "a ski that is through a thin fence does not pull the skier after it");
}
{
  const q = new WorldQueries({ buildings: [], roads: [], pistes: [], lifts: [], venues: [], lakes: [], spawns: [] }, 200);
  q.groundAt = () => 10;
  const a = 0.6;
  q.addBox(0, 0, 1.25, 0.2, -a, 0.36);
  q.lastIsLow();
  const free = (along, across, y) => {
    const x = Math.cos(a) * along - Math.sin(a) * across,
      z = Math.sin(a) * along + Math.cos(a) * across;
    return !q.collide(new THREE.Vector3(x, y, z), 0.35);
  };
  ok(!free(1.2, 0, 10) && !free(-1.2, 0.3, 10) && free(0, 1, 10) && free(1.8, 0, 10), "a log stops a skier along its whole length and nowhere else");
  ok(free(0, 0, 12), "and nobody who jumps over it");
  const slope = new WorldQueries({ buildings: [], roads: [], pistes: [], lifts: [], venues: [], lakes: [], spawns: [] }, 200);
  slope.groundAt = (x) => 10 + x * 0.6;
  slope.addBox(0, 0, 1.25, 0.2, 0, 0.36);
  slope.lastIsLow();
  ok(slope.collide(new THREE.Vector3(1.2, 10.72, 0), 0.35), "on a steep slope its upper end stops skiers too");
}
{
  const f = field();
  const plates = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 40);
  const many = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 40);
  for (let i = 0; i < 40; i++) for (const m of [plates, many]) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(100 + i * 5, 2, 0));
  f.poles.add(many, (i) => instancePart(plates, i));
  let bent = 0;
  for (let i = 0; i < 40; i++) {
    f.poles.pass(100 + i * 5, 0.1, 100 + i * 5, -0.1, 2, 0.4, DT);
    f.poles.step(DT);
    if (many.instanceMatrix.array[i * 16 + 5] < 1) bent++;
    many.instanceMatrix.clearUpdateRanges();
    for (let k = 0; k < 200; k++) f.poles.step(DT);
  }
  ok(bent === 40, `poles go on bending while their plates are hidden (${bent} of 40)`);
}
{
  const R = 0.2;
  const trunk = {
    collide(p, r) {
      const dx = p.x - 0.3,
        dz = p.z + 0.65;
      const d = Math.hypot(dx, dz);
      if (d >= R + r) return false;
      p.x = 0.3 + (dx / d) * (R + r);
      p.z = -0.65 + (dz / d) * (R + r);
      return true;
    },
  };
  const p = skier(0, 0);
  keepSkisOut(trunk, p);
  ok(p.x < -0.05, "a trunk beside the tip pushes the ski sideways");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
