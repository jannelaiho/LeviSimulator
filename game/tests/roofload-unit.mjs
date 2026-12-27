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
export { isAtRoof, validRoof } from "./src/roofload/wire.ts";
export { planRoofAccess, worldProbes, toWorld } from "./src/roofstairs/plan.ts";
export { RoofSolids } from "./src/roofstairs/solids.ts";
export { surfaceAt, SWEPT_ID } from "./src/sim/climbShape.ts";
export { landingY } from "./src/world/landing.ts";
export { outdoorEnv } from "./src/player/throwables.ts";
export { seasonFrame } from "./src/season/index.ts";
export { default as feature } from "./src/roofload/roofload.late.feature.ts";
export { newState } from "./src/sim/state.ts";
export { place } from "./src/place/index.ts";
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
    Snow.snowAge(rec, 0, 0, DAY) === 0 &&
      Snow.snowAge(rec, 0, 0, DAY + 3) === 3 &&
      Snow.snowAge(rec, 0, 0, DAY + 6) === 6 &&
      Snow.snowAge(rec, 0, 0, DAY + 90) === Snow.snowAge(undefined, 0, 0, DAY + 90),
    "a cleared part grows for a week, then it goes like a roof nobody cleared",
  );
  ok(
    Snow.snowAge(rec, 0, 0, DAY - 1) === 0 && Snow.snowAge(rec, 3, 0, DAY - 400) === Snow.snowAge(undefined, 3, 0, DAY - 400),
    "a day ahead makes no snow, and a clearing from far in the future is forgotten",
  );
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
  Book.applyRoofCommand(s, { a: "harm", roof: "r", what: "person" });
  Book.applyRoofCommand(s, { a: "door", roof: "r", day: DAY });
  ok(s.roofload.r.fine === 15 && s.roofload.r.door === DAY, "a person under it costs 15 euros, and the door remembers the day it was freed");
  s.roofload.r.fine = 0;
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
  const [rx, rz] = M.place.roofs[2].map((n) => n * 100);
  const here = [rx + 1000, 0, rz, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  const fine = [2, 5, 80, rx, rz];
  ok(M.validRoof("mark", fine, here) && M.validRoof("done", [2, rx, rz], here), "a slab and a freed door pass the server");
  ok(
    ![
      ["mark", fine, null],
      ["mark", fine, [...here.slice(0, 11), "v1"]],
      ["mark", [2, 5, 80, rx, rz + 2000], here],
      ["mark", [1, 5, 80, rx, rz], here],
      ["mark", fine, [rx + 9000, 0, rz, ...here.slice(3)]],
      ["mark", [2, 24, 80, rx, rz], here],
      ["mark", [2, 5, 0, rx, rz], here],
      ["mark", [2, 5, 251, rx, rz], here],
      ["mark", [-1, 5, 80, rx, rz], here],
      ["mark", ["2", 5, 80, rx, rz], here],
      ["mark", fine.slice(1), here],
      ["mark", [32, 5, 80, rx, rz], here],
      ["done", [2, rx, rz], [...here.slice(0, 11), "v1"]],
      ["done", [2, rx, rz + 2000], here],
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
let depth = 1,
  cleared = null;
const roofs = ids.map(([key, id], i) => {
  const b = f.buildings.find((x) => x.id === id);
  const roof = Faces.planRoof(key, i, b, town.roofInfo.get(id), town.doors);
  if (roof)
    q.shapeRoof(
      id,
      Faces.gableOf(roof, (x, z) => {
        const fa = Faces.faceAt(roof, x, z);
        return fa && Faces.partAt(fa, Faces.alongOf(fa, x, z)) !== cleared ? Math.min(0.4, depth * 0.5) : 0;
      }),
    );
  return { key, id, roof, way: plan.list.find((a) => a.building === id) };
});
ok(
  JSON.stringify(M.place.roofs) === JSON.stringify(roofs.map(({ roof }) => [Math.round(roof.x), Math.round(roof.z), Math.ceil(roof.reach)])),
  "the server knows where the six roofs are (place.json)",
);
ok(roofs.length === 6 && roofs.every((r) => r.roof && r.way), "each of the six has a plain two-sided roof and a way up");
ok(
  roofs.every(({ roof: r }, i) =>
    [
      r.door,
      ...r.faces.flatMap((fa) =>
        Array.from({ length: fa.parts }, (_, k) => Faces.partMiddle(fa, fa.first + k)).map((mid) => ({ x: fa.x + fa.sx * mid, z: fa.z + fa.sz * mid })),
      ),
    ].every((at) => M.isAtRoof(i, at.x * 100, at.z * 100)),
  ),
  "every part and door of a roof counts as at that roof",
);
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

{
  const { roof } = roofs[0];
  const n = q.climbShapes(roof.x, roof.z, 0, near);
  let had = false,
    clean = true;
  for (let i = 0; i < n; i++) had ||= !!near[i].gable;
  for (let x = roof.x - 60; x < roof.x + 60; x += 3)
    for (let i = 0, m = q.climbShapes(x, roof.z, 2, near); i < m; i++) if (near[i].gable && !near[i].poly) clean = false;
  ok(had && clean, "a post that reuses a roof's slot does not keep its gable");

  let through = 0;
  for (const { roof } of roofs) {
    const f0 = roof.faces[0];
    for (const end of [-1, 1])
      for (const above of [1, 1.5, 2.5]) {
        if (above > f0.run * f0.slope - 1) continue;
        let stopped = false;
        for (let d = f0.length / 2 + 6; d > f0.length / 2 - 4 && !stopped; d -= 0.3) {
          const p = new M.THREE.Vector3(roof.x + f0.sx * end * d, f0.eaveY + above, roof.z + f0.sz * end * d);
          stopped = q.collide(p, 0.06, p.y, true) || M.landingY(w.world, p.x, p.z, p.y) > w.world.heightAt(p.x, p.z) + 0.5;
        }
        if (!stopped) through++;
      }
  }
  ok(through === 0, `a snowball at a gable hits the wall (${through} flew through)`);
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
{
  depth = 1;
  const env = M.outdoorEnv(world, new M.THREE.Group(), () => ({}));
  const n = new M.THREE.Vector3();
  const pos = new M.THREE.Vector3();
  let slides = 0;
  const lost = [];
  for (const { roof } of roofs)
    for (const fa of roof.faces)
      for (let part = fa.first; part < fa.first + fa.parts; part++)
        for (const way of [-1, 1]) {
          const into = part + way;
          if (into < fa.first || into >= fa.first + fa.parts) continue;
          cleared = part;
          for (const up of [0.25, 0.5, 0.75]) {
            const start = Faces.partMiddle(fa, part),
              u = fa.run * up;
            const at = (s) => [fa.x + fa.sx * s - fa.nx * u, fa.z + fa.sz * s - fa.nz * u];
            const bare = env.floor(...at(start), fa.eaveY + 9);
            pos.set(0, bare + 0.03, 0);
            let hit = false;
            for (let d = 0; d <= Faces.partWidth(fa); d += 0.05) {
              const was = pos.y;
              [pos.x, pos.z] = at(start + way * d);
              pos.y -= 0.01;
              hit ||= !!env.wall(pos, 0.15, n, was);
              pos.y = Math.max(pos.y, env.floor(pos.x, pos.z, was));
            }
            slides++;
            if (hit || Math.abs(pos.y - bare - 0.4) > 0.05) lost.push(`${roof.key} ${part} ${hit ? "wall" : (pos.y - bare).toFixed(2)}`);
          }
        }
  cleared = null;
  ok(
    slides > 100 && !lost.length,
    `a pan that slides from a cleared part into the deep snow beside it stays on the roof (${lost.length} of ${slides} do not${lost
      .slice(0, 3)
      .map((l) => `, ${l}`)
      .join("")})`,
  );
}
const keys = (o = {}) => ({ forward: 0, right: 0, run: false, jump: false, camYaw: 0, ...o });
depth = 1;
ok(roofs.filter((r) => r.way.kind === "ladder").length === 4, "four of them have a ladder");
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
    const swept = p.clm?.id === M.SWEPT_ID;
    go(
      5,
      () => keys({ camYaw: yaw, forward: 1 }),
      () => p.mode === "crashed" || (s.brawl?.downT ?? 0) > 0,
    );
    ok(swept && p.y < fa.eaveY - 1.5 && p.mode === "crashed", `${roof.key}: whoever rides the slab down ${where} ends up in the snow below`);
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
  const [, far] = roof.faces;
  const drop = (n) => slabs.release(roof, undefined, far, far.first + n, 0.5, false);
  drop(0);
  for (let i = 0; i < 120 && landed < 30; i++) slabs.update(1 / 30);
  drop(1);
  drop(2);
  ok(
    over === 2 && !slabs.falling(roof, far.first) && slabs.falling(roof, far.first + 1) && slabs.falling(roof, far.first + 2),
    "a third slab at once takes the place of the one furthest along",
  );
  for (let i = 0; i < 400; i++) slabs.update(1 / 30);
  ok(over === 4 && !slabs.busy, "and the others land");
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
const FAR_DAY = 30_000;
{
  let slept = 0;
  let work = null,
    frame = null,
    heard = null;
  const sent = [],
    toasts = [],
    cmds = [],
    launched = [];
  const s = M.newState(0, 0, 1);
  const p = s.player;
  const villager = { x: 0, y: 0, z: 0, role: "tourist", kind: "walker" };
  let welcomed = 0;
  const net = {
    onWelcome: () => welcomed++,
    selfId: "me",
    client: { isOnline: true },
    sendQuest: (op, _qid, data) => {
      sent.push([op, data]);
      heard("me", "", op, data);
      return true;
    },
    sendCatchUp: (...m) => net.sendQuest(...m),
    listenQuest: (_qid, fn) => {
      heard = fn;
      return () => {};
    },
  };
  const ctx = {
    world: { ...world, isOnRoad: () => false, roofs: town.roofInfo, doors: town.doors, roofMaterial: new M.THREE.MeshLambertMaterial(), shapeRoof() {} },
    scene: new M.THREE.Scene(),
    get: (k) => (k === "net" ? net : { plan }),
    maybe: (k) => (k === "daily" ? { now: () => (FAR_DAY + 0.5 + slept) * 86_400_000 } : undefined),
    state: () => s,
    push: (c) => {
      cmds.push(c.cmd);
      if (c.type === "roofload") Book.applyRoofCommand(s, c.cmd);
    },
    toast: (t) => toasts.push(t),
    npcs: {
      snowPuff() {},
      say() {},
      hittables: (out) => {
        out.length = 0;
        out.push(villager);
        return out;
      },
      launch: (b) => launched.push(b) > 0,
    },
    avatar: { emote: null },
    onFrame: (_k, fn) => {
      frame = fn;
      return () => {};
    },
    onDispose() {},
    debug: (_k, v) => {
      work = v;
    },
  };
  M.feature.mount(ctx);
  const run = (sec) => {
    for (let t = 0; t < sec; t += 1 / 20) frame({ playing: true, paused: false, dt: 1 / 20, state: s });
  };
  const site = work.sites[1];
  const { roof } = site;
  const shiftTo = (index, age) => {
    for (let n = 0; n < 8; n++, work.setDayShift(work.dayShift + 1)) if (Snow.snowAge(undefined, index, 0, work.day) === age) return;
  };
  const spot = (part, u) => {
    const f = Faces.faceOf(roof, part),
      mid = Faces.partMiddle(f, part);
    return { x: f.x + f.sx * mid - f.nx * u, z: f.z + f.sz * mid - f.nz * u, y: f.eaveY + u * f.slope, yaw: Math.atan2(-f.nx, -f.nz) };
  };
  const cutPart = (part) => {
    Object.assign(p, spot(part, Faces.faceOf(roof, part).run * 0.8), { mode: "walk", grounded: true, clm: null });
    run(0.1);
    let strokes = 0;
    while (site.ages[part] >= 2 && strokes < 9) {
      work.dig(s);
      strokes++;
      run(0.6);
    }
    return strokes;
  };
  const day0 = work.day;
  shiftTo(1, 5);
  ok(work.sites.length === 6 && day0 === FAR_DAY, "the day comes from the server's clock, not the device's");

  const { x: vx, z: vz } = spot(0, -2.2);
  Object.assign(villager, { x: vx, z: vz, y: w.world.heightAt(vx, vz) });
  s.drive = { ...(s.drive ?? {}), vehicles: [{ id: 9, kind: "car", name: "rental", damage: 0, x: vx, z: vz }] };
  const strokes = cutPart(0);
  run(6);
  ok(
    strokes === 4 && sent.length === 1 && sent[0][0] === "mark" && sent[0][1][0] === 1 && sent[0][1][1] === 0,
    `four strokes cut a part and tell the friends (${strokes})`,
  );
  ok(
    launched.length === 1 && s.roofload[roof.key].fine === 55 && s.drive.vehicles[0].damage === 22,
    "a villager and a car below are hit once each, 55 euros together",
  );
  villager.x = s.drive.vehicles[0].x = 0;

  const eave = [Math.round(roof.x * 100), Math.round(roof.z * 100)];
  heard("me", "", "mark", [1, 1, 60, ...eave]);
  heard("b", "", "mark", [1, 1, 60, eave[0] + 9000, eave[1]]);
  ok(cmds.filter((c) => c.a === "clear").length === 1, "a slab at a place where that roof is not is not believed");
  for (let i = 0; i < 2; i++) heard("b", "", "mark", [1, 1, 60, ...eave]);
  heard("b", "", "mark", [1, 23, 60, ...eave]);
  heard("b", "", "mark", [31, 1, 60, 0, 0]);
  const clears = cmds.filter((c) => c.a === "clear");
  ok(clears.length === 2 && clears[1].part === 1 && !clears[1].paid && sent.length === 1, "a friend's slab comes down once here, unpaid and not told again");

  const money = s.stats.money;
  for (let part = 2; part < roof.parts; part++) cutPart(part);
  run(7);
  const { owed, fine } = s.roofload[roof.key];
  ok(owed > fine && s.stats.money === money && toasts.length === 1, "a clear roof pays nothing while the door is buried, and says so once");
  const { door } = roof;
  Object.assign(p, { x: door.x, z: door.z, y: w.world.heightAt(door.x, door.z) });
  for (let i = 0; i < 3; i++) {
    work.digDoor(s);
    run(0.6);
  }
  run(1);
  ok(
    sent.at(-1)[0] === "done" && s.stats.money === money + owed - fine && !work.doorLabel(s),
    "three strokes free the door, and the roof is paid less the damage",
  );

  const lone = work.sites[4].roof;
  shiftTo(4, 7);
  Object.assign(p, { x: lone.x + 20, z: lone.z, y: w.world.heightAt(lone.x + 20, lone.z) });
  const seen = cmds.length;
  run(100);
  ok(
    cmds.slice(seen).some((c) => c.a === "clear" && c.roof === lone.key && !c.paid),
    "a part left for a week comes down by itself, unpaid",
  );

  const boards = () => work.boards.signs.filter((b) => b.visible).length;
  const inWinter = boards();
  const turn = (iso) => {
    M.seasonFrame(Date.parse(iso), 1);
    run(11);
  };
  turn("2027-05-25T12:00:00Z");
  ok(
    inWinter > 0 && boards() === 0 && work.sites.every((q) => q.ages.every((a) => a === 0)),
    `without snow the ${inWinter} boards are gone and the roofs are clear`,
  );
  turn("2027-01-15T12:00:00Z");
  ok(boards() === inWinter, "and they are back with the winter");

  const later = work.sites[3];
  const today = work.day;
  const fell = Array(24).fill(0);
  fell[0] = 80;
  fell[1] = 250;
  const roster = (day, over = {}) => {
    const r = { roof: 3, door: 1, fell, ...over };
    const half = (from) =>
      r.fell
        .slice(from, from + 12)
        .map((n) => n.toString(36).padStart(2, "0"))
        .join("");
    return [r.roof, day, r.door, half(0), half(12)];
  };
  Object.assign(p, { x: later.roof.x + later.roof.reach + 5, z: later.roof.z });
  const before = { sent: sent.length, cmds: cmds.length };
  const bad = [
    ["x", today, 1, "", ""],
    roster(today).slice(0, 4),
    roster(today, { roof: 32 }),
    roster(today, { fell: Array(24).fill(251) }),
    roster(today - 7),
  ];
  heard("b", "", "roster", roster(today));
  for (const b of bad) heard(-1, "", "roster", b);
  run(0.2);
  ok(cmds.length === before.cmds, "another player, a broken message and an old day clear no roof");
  heard(-1, "", "roster", roster(today));
  frame({ playing: false, paused: false, dt: 1 / 20, state: s });
  ok(cmds.length === before.cmds, "what the room tells waits for the game to run");
  run(0.2);
  const rec = s.roofload[later.roof.key];
  ok(
    rec.days[0] === today && rec.days[1] === today && !rec.days[2] && rec.door === today && rec.owed === 0,
    "who joins later has the parts and the door cleared today, unpaid",
  );
  ok(
    later.depths[0] === 0 && later.fell[0] === 0.8 && later.fell[1] === 2.5 && !work.slabs.falling(later.roof) && sent.length === before.sent,
    "the roof is bare and the heap lies below at once, with nothing sliding and nothing told again",
  );
  const known = cmds.length;
  heard(-1, "", "roster", roster(today));
  heard(-1, "", "roster", roster(today - 1));
  run(0.2);
  ok(cmds.length === known && rec.door === today, "heard again after a reconnect, or from yesterday, it changes nothing");
  const other = work.sites[5];
  heard(-1, "", "roster", roster(today - 1, { roof: 5, door: 0 }));
  run(0.2);
  ok(s.roofload[other.roof.key].days[0] === today - 1, "what was cleared just before midnight counts for that day");
  slept = 3;
  heard(-1, "", "roster", roster(today + 3, { roof: 5, door: 0 }));
  run(0.2);
  ok(s.roofload[other.roof.key].days[0] === today + 3, "a device that slept for days takes the news of the day it wakes on");
  slept = 0;
  work.setDayShift(work.dayShift);

  const away = work.sites[0];
  const own = Array(24).fill(0);
  const spare = { days: [today - 2, today - 1, today - 9], fell: [70, 0, 50], owed: 0, fine: 0, door: today - 1 };
  s.roofload[away.roof.key] = structuredClone(spare);
  sent.length = 0;
  run(1);
  ok(!sent.length, "what I cleared alone waits until I am at that roof");
  Object.assign(p, { x: away.roof.x + away.roof.reach + 5, z: away.roof.z });
  net.sendQuest = () => false;
  run(5);
  const answer = (q) => heard("me", "", ...q);
  net.sendQuest = (op, _qid, data) => {
    sent.push([op, data]);
    answer([op, data]);
    return true;
  };
  run(20);
  const place = [Math.round(away.roof.x * 100), Math.round(away.roof.z * 100)];
  own[0] = 70;
  const first = [...roster(today - 2, { roof: 0, door: 0, fell: own }), ...place];
  own[0] = 0;
  own[1] = 1;
  const second = [...roster(today - 1, { roof: 0, door: 1, fell: own }), ...place];
  ok(
    JSON.stringify(sent) ===
      JSON.stringify([
        ["prog", first],
        ["prog", second],
      ]),
    "there the room is told, also after a send that failed, once and a day at a time, not of what is older than a week",
  );
  net.onWelcome("levi", true);
  heard(-1, "", "roster", first.slice(0, 5));
  heard(-1, "", "roster", second.slice(0, 5));
  run(20);
  ok(welcomed === 1 && sent.length === 2, "after a short drop a room that knows is not told again");
  net.onWelcome("levi", true);
  heard(-1, "", "roster", first.slice(0, 5));
  run(20);
  ok(sent.length === 3 && JSON.stringify(sent[2][1]) === JSON.stringify(second), "but it is told what never arrived");
  net.onWelcome("other", false);
  run(20);
  ok(sent.length === 5, "another room is told too");
  const silent = [];
  net.sendQuest = (op) => silent.push(op);
  net.onWelcome("old", false);
  run(60);
  ok(silent.length === 3, "a server that does not answer is told three times");
  net.onWelcome("levi", false);

  sent.length = 0;
  s.roofload = {};
  heard("b", "", "prog", [...second.slice(0, 5), place[0] + 9000, place[1]]);
  run(0.2);
  ok(!s.roofload[away.roof.key]?.days[1], "a roster from another place is not believed");
  heard("b", "", "prog", second);
  run(1);
  const heardOf = s.roofload[away.roof.key];
  ok(
    heardOf.days[1] === today - 1 && heardOf.door === today - 1 && heardOf.owed === 0 && !work.slabs.falling(away.roof) && !sent.length,
    "a friend's roster clears the parts here at once, with nothing sliding",
  );
  s.roofload = undefined;
  work.seen = null;
  run(0.2);
  ok(s.roofload?.[away.roof.key]?.days[1] === today - 1, "another character in the same room gets the roofs of the room");

  s.roofload = { [away.roof.key]: { days: Array(3).fill(today + 9), fell: Array(3).fill(50), owed: 0, fine: 0, door: today + 9 } };
  silent.length = 0;
  heard("b", "", "prog", second);
  run(0.2);
  ok(
    s.roofload[away.roof.key].days[1] === today - 1 && s.roofload[away.roof.key].door === today - 1,
    "a clearing from a clock that ran ahead does not hide the room's news",
  );
  s.roofload = undefined;
  heard("b", "", "mark", [0, 4, 60, ...place]);
  heard("b", "", "done", [0, ...place]);
  run(20);
  ok(
    s.roofload[away.roof.key].days[4] === today && s.roofload[away.roof.key].door === today && !silent.length,
    "what a friend cleared is not told back to the room",
  );

  const [, , torn] = ids;
  const all = work;
  const warn = console.warn;
  console.warn = () => {};
  M.feature.mount({ ...ctx, world: { ...ctx.world, features: { ...f, buildings: f.buildings.filter((b) => b.id !== torn[1]) } } });
  console.warn = warn;
  ok(
    work !== all && work.sites.length === 5 && work.sites.every((q) => q.roof.index === ids.findIndex(([key]) => key === q.roof.key)),
    "a roof missing from the map leaves the numbers of the others as they are",
  );
}
if (bad) process.exitCode = 1;
