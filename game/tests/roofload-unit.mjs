import { readFileSync } from "node:fs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
import * as THREE from "three";
export { THREE };
export * as Book from "./src/roofload/book.ts";
export * as Snow from "./src/roofload/snow.ts";
export * as Faces from "./src/roofload/faces.ts";
export * as Slab from "./src/roofload/slabs.ts";
export { loadGeometry } from "./src/roofload/loadMesh.ts";
export { fallenHeight } from "./src/roofload/fallen.ts";
export { validRoof } from "./src/roofload/wire.ts";
export { planRoofAccess, worldProbes, toWorld } from "./src/roofstairs/plan.ts";
export { RoofSolids } from "./src/roofstairs/solids.ts";
export { surfaceAt } from "./src/sim/climbShape.ts";
export { newState } from "./src/sim/state.ts";
export { step } from "./src/sim/index.ts";
`);
const { Book, Snow, Faces, Slab } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DAY = 20809;
{
  const ages = Array.from({ length: 6 }, (_, i) => Snow.snowAge(undefined, i, 0, DAY));
  ok(new Set(ages).size === 6, `a new player meets six roofs of different depths (${ages})`);
  const next = Array.from({ length: 6 }, (_, i) => Snow.snowAge(undefined, i, 0, DAY + 1));
  ok(
    next.every((a, i) => a === (ages[i] + 1) % 8),
    "a roof nobody of yours has touched gains a day each day and starts again",
  );
  const rec = { days: [DAY], fell: [80], owed: 0, fine: 0, door: 0 };
  ok(
    Snow.snowAge(rec, 0, 0, DAY) === 0 && Snow.snowAge(rec, 0, 0, DAY + 3) === 3 && Snow.snowAge(rec, 0, 0, DAY + 90) === 7,
    "a cleared part grows for a week and stays",
  );
  ok(Snow.snowAge(rec, 0, 0, DAY - 5) === 0, "a device clock set back does not make snow");
  const depths = [0, 1, 2, 4, 7].map((a) => Snow.snowDepth(a, DAY + 40));
  ok(
    depths[0] === 0 && depths.every((d, i) => !i || d > depths[i - 1]) && depths[4] > 0.7 && depths[4] < 1.3,
    `a week is about a metre (${depths.map((d) => d.toFixed(2))})`,
  );
  ok(!Snow.isHeavy(1) && Snow.isHeavy(2) && !Snow.isOverdue(6) && Snow.isOverdue(7), "worth digging from the second day, coming down by itself after a week");
}

const cut = (s, part, cm, paid = true, day = DAY) => Book.applyRoofCommand(s, { a: "clear", roof: "r", part, day, cm, paid });
{
  const s = M.newState(0, 0, 1);
  const money = s.stats.money;
  cut(s, 3, 80);
  cut(s, 3, 80);
  cut(s, 0, 100, false);
  const owed = Book.partPay(80);
  ok(s.roofload.r.owed === owed && s.stats.money === money, "a part pays once a day, not when it fell by itself, and only when the roof is done");
  ok(JSON.stringify(s.roofload.r.days) === JSON.stringify([DAY, 0, 0, DAY]), "each part remembers its own day");
  Book.applyRoofCommand(s, { a: "settle", roof: "r" });
  Book.applyRoofCommand(s, { a: "settle", roof: "r" });
  ok(s.stats.money === money + owed && s.roofload.r.owed === 0, "settling pays once");
  cut(s, 5, 100);
  s.drive = { ...(s.drive ?? {}), vehicles: [{ id: 9, kind: "car", name: "rental", damage: 90 }] };
  Book.applyRoofCommand(s, { a: "harm", roof: "r", what: "car", car: 9 });
  Book.applyRoofCommand(s, { a: "settle", roof: "r" });
  ok(
    s.stats.money === money + owed && s.drive.vehicles[0].damage === 99 && s.brawl.heat > 0,
    "a car under the roof eats the pay, is dented but not wrecked, and the police hear of it",
  );
  for (const c of [{ part: -1 }, { part: 24 }, { part: 1.5 }]) Book.applyRoofCommand(s, { a: "clear", roof: "r", day: DAY + 1, cm: 10, paid: true, ...c });
  ok(s.roofload.r.owed === 0, "a part that is not there pays nothing");
  s.roofload = { r: { days: ["x", -4, DAY], fell: null, owed: 1e9, fine: Number.NaN }, q: null };
  Book.cleanRoofBook(s);
  ok(JSON.stringify(s.roofload) === JSON.stringify({ r: { days: [0, 0, DAY], fell: [], owed: 1000, fine: 0, door: 0 } }), "a broken save is mended");
  s.roofload = 7;
  Book.cleanRoofBook(s);
  ok(s.roofload === undefined, "or dropped");
}

{
  const here = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  const fine = [2, 5, 80, 1000, 2000];
  ok(M.validRoof("mark", fine, here) && M.validRoof("done", [2, 1000, 2000], here), "a slab and a freed door pass the server");
  ok(
    ![
      ["mark", fine, null],
      ["mark", fine, [...here.slice(0, 11), "v1"]],
      ["mark", [2, 5, 80, 1000, 20_000], here],
      ["mark", [2, 24, 80, 0, 0], here],
      ["mark", [2, 5, 0, 0, 0], here],
      ["mark", [2, 5, 251, 0, 0], here],
      ["mark", [-1, 5, 80, 0, 0], here],
      ["mark", ["2", 5, 80, 0, 0], here],
      ["mark", fine.slice(1), here],
      ["done", fine, here],
      ["open", fine, here],
    ].some((a) => M.validRoof(...a)),
    "from indoors, from far away or misshapen they do not",
  );
}

const w = buildWorld(M);
const { q, f, town, hf } = w;
const ids = Object.entries(JSON.parse(readFileSync(new URL("../../places/levi/anchors/roofs.json", import.meta.url), "utf8")).features);
const plan = M.planRoofAccess(f.buildings, f.venues, town.roofInfo, M.worldProbes({ ...w.world, ground: { hf } }), town.windows);
const solids = new M.RoofSolids(plan.list);
let depth = 1;
const roofs = ids.map(([key, id], i) => {
  const b = f.buildings.find((x) => x.id === id);
  const roof = Faces.planRoof(key, i, b, town.roofInfo.get(id), town.doors);
  if (roof)
    q.shapeRoof(
      id,
      Faces.gableOf(roof, (x, z) => (Faces.faceAt(roof, x, z) ? Math.min(0.4, depth * 0.5) : 0)),
    );
  return { key, id, roof, way: plan.list.find((a) => a.building === id) };
});
ok(roofs.length === 6 && roofs.every((r) => r.roof && r.way), "each of the six has a plain two-sided roof and a way up");
ok(
  roofs.every((r) => r.roof.door),
  "and a door under the snow",
);
ok(
  roofs.every((r) => r.roof.parts <= 24),
  `no roof has more parts than fit on the wire (${roofs.map((r) => r.roof.parts)})`,
);

const near = [];
const top = (x, z) => {
  let y = -Infinity;
  for (let i = 0, n = q.climbShapes(x, z, 0, near); i < n; i++) if (near[i].poly) y = Math.max(y, M.surfaceAt(near[i], x, z));
  return y;
};
{
  depth = 0;
  let worst = 0;
  for (const { roof, id } of roofs) {
    const r = town.roofInfo.get(id).ridge;
    for (const t of [0.05, 0.3, 0.5, 0.95]) {
      const x = r[0] + (r[3] - r[0]) * t,
        z = r[2] + (r[5] - r[2]) * t;
      worst = Math.max(worst, Math.abs(top(x, z) - (roof.faces[0].eaveY + roof.faces[0].run * roof.faces[0].slope)));
    }
  }
  ok(worst < 0.2, `people stand on the ridge from gable to gable (${worst.toFixed(2)} m off)`);
}

const normal = new M.THREE.Vector3();
const world = {
  ...w.world,
  features: f,
  normalAt: (x, z, o) => Object.assign(o, w.world.normalAt(x, z, normal)),
  climbShapes: (x, z, r, out) => solids.climbShapes(x, z, r, out, q.climbShapes(x, z, r, out)),
  collide: (p, r, feet, minPost, thrown) => w.world.collide(p, r, feet, minPost, thrown) | solids.collide(p, r, feet, minPost ?? 0, thrown),
  liftPath: () => null,
};
const keys = (o = {}) => ({ forward: 0, right: 0, run: false, jump: false, camYaw: 0, ...o });
depth = 1;
for (const { roof, way } of roofs.filter((r) => r.way.kind === "ladder")) {
  const s = M.newState(0, 0, 1);
  const p = s.player;
  const [x, z] = M.toWorld(way, 0, way.off + 0.6);
  const yaw = Math.atan2(way.nx, way.nz);
  Object.assign(p, { mode: "walk", x, z, y: w.world.heightAt(x, z), yaw, grounded: true, perch: null });
  const go = (sec, inp, until = () => false) => {
    for (let t = 0; t < sec && !until(); t += 1 / 60) M.step(s, inp(t), [], world, 1 / 60);
  };
  const climbUp = () => {
    go(0.2, () => keys({ camYaw: yaw }));
    go(
      1,
      (t) => keys({ camYaw: yaw, forward: 1, jumpCharge: true, jump: t < 0.01, jumpHeld: t < 0.01, jumpRelease: t > 0.01 }),
      () => p.clm,
    );
    go(
      25,
      () => keys({ camYaw: yaw }),
      () => !p.clm,
    );
  };
  climbUp();
  const up = p.y > roof.faces[0].eaveY - 0.5;
  go(
    14,
    () => keys({ camYaw: yaw, forward: 1 }),
    () => roof.faces.every((fa) => fa.run - Faces.upOf(fa, p.x, p.z) < 0.5),
  );
  const f0 = Faces.faceAt(roof, p.x, p.z);
  const ridge = f0 && f0.run - Faces.upOf(f0, p.x, p.z) < 0.6 && p.y > f0.eaveY + f0.run * f0.slope - 0.4;
  const right = (roof.x - p.x) * Math.cos(yaw) - (roof.z - p.z) * Math.sin(yaw) > 0;
  const side = yaw + (right ? -Math.PI / 2 : Math.PI / 2);
  const x0 = p.x,
    z0 = p.z;
  go(1.5, () => keys({ camYaw: side, forward: 1 }));
  const walked = Math.hypot(p.x - x0, p.z - z0);
  ok(
    up && ridge && walked > 1.5 && Faces.faceAt(roof, p.x, p.z) && p.mode === "walk",
    `${roof.key}: up the ladder through a metre of snow, to the ridge and along it (${walked.toFixed(1)} m)`,
  );
  const ride = (where) => {
    const fa = Faces.faceAt(roof, p.x, p.z);
    const u = Faces.upOf(fa, p.x, p.z);
    const cmd = { a: "swept", x: p.x + fa.nx * u, y: fa.eaveY, z: p.z + fa.nz * u, nx: fa.nx, nz: fa.nz, seconds: 1.5 };
    M.step(s, keys(), [{ type: "roofload", cmd }], world, 1 / 60);
    go(
      5,
      () => keys({ camYaw: yaw, forward: 1 }),
      () => p.mode === "crashed" || (s.brawl?.downT ?? 0) > 0,
    );
    ok(p.y < fa.eaveY - 1.5 && p.mode === "crashed", `${roof.key}: whoever rides the slab down ${where} ends up in the snow below`);
  };
  ride("from the ridge");
  Object.assign(p, { mode: "walk", x, z, y: w.world.heightAt(x, z), yaw, grounded: true, perch: null, crashT: 0, vx: 0, vz: 0 });
  climbUp();
  go(0.5, () => keys({ camYaw: yaw, forward: 1 }));
  ride("above the ladder");
}

{
  let harmed = 0,
    landed = 0,
    over = 0,
    out = 0;
  const { roof, id } = roofs[0];
  const slabs = new Slab.Slabs(
    new M.THREE.MeshBasicMaterial(),
    2,
    6,
    4,
    (x, z) => w.world.heightAt(x, z),
    (b, x, _y, z) => {
      landed++;
      if (b.mine) harmed++;
      out = Math.max(out, -Faces.upOf(b.face, x, z));
    },
    () => over++,
  );
  slabs.release(roof, town.roofInfo.get(id), roof.faces[0], 2, 0.8, true);
  ok(slabs.busy && slabs.falling(roof, 2) && !slabs.falling(roof, 1), "a released slab is on its way");
  let t = 0;
  for (; t < 12 && slabs.busy; t += 1 / 30) slabs.update(1 / 30);
  ok(landed === 24 && harmed === 24 && over === 1 && !slabs.mesh.visible, `every lump lands once and the slab is over (${t.toFixed(1)} s)`);
  ok(out > 1.5 && out < 6, `it lands ${out.toFixed(1)} m out at most`);
  for (let i = 0; i < 3; i++) slabs.release(roof, undefined, roof.faces[1], roof.faces[1].first + i, 0.5, false);
  for (let i = 0; i < 400; i++) slabs.update(1 / 30);
  ok(over === 4 && !slabs.busy, "a third slab at once takes the place of the one furthest along");
  const secs = Slab.slideSeconds(roof.faces[0].run, roof.faces[0].slope);
  ok(secs > 1 && secs < 5, `from the ridge it slides ${secs.toFixed(1)} s`);
}

{
  let most = 0,
    clean = true;
  for (const { roof, id } of roofs) {
    const full = Array(roof.parts).fill(1),
      ages = Array(roof.parts).fill(7);
    const g = M.loadGeometry(roof, town.roofInfo.get(id), ages, full, DAY);
    most = Math.max(most, g.getAttribute("position").count / 3);
    clean &&= [...g.getAttribute("position").array, ...g.getAttribute("normal").array].every(Number.isFinite);
  }
  const { roof } = roofs[0];
  ok(clean && most < 2600, `the snow of a full roof is at most ${most} triangles`);
  ok(M.loadGeometry(roof, undefined, Array(roof.parts).fill(0), Array(roof.parts).fill(0), DAY) === null, "a clear roof draws nothing");
  const fell = Array(roof.parts).fill(0);
  fell[1] = 0.8;
  const fa = roof.faces[0],
    mid = Faces.partMiddle(fa, 1);
  ok(
    M.fallenHeight(fa, fell, mid, 1.5) > 0.6 && M.fallenHeight(fa, fell, mid, 4.3) === 0 && M.fallenHeight(fa, fell, mid + 8, 1.5) === 0,
    "the heap lies under its own part",
  );
}
if (bad) process.exitCode = 1;
