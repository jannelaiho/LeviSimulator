import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export { makeLayout, makeCollider } from "./src/interiors/layout.ts";
export { InteriorLife } from "./src/interiors/life.ts";
export { buildInterior } from "./src/interiors/build.ts";
export { staffAside, staffPose } from "./src/interiors/staff.ts";
export { newPose, NUMERIC_POSE_KEYS } from "./src/npc/rig.ts";
export * as THREE from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { venues } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const FPS = 60;
const STEP_M = 0.08;
const TURN = 0.5;
/** Codes and sums, not angles. */
const NOT_ANGLES = new Set(["expr", "held", "heldTilt", "rest", "restArms", "cig", "cigPuff"]);
const ANGLES = M.NUMERIC_POSE_KEYS.filter((k) => !NOT_ANGLES.has(k));
const atWork = M.newPose();
const who = (n) => `${n.spot.role} at ${n.spot.x.toFixed(1)}, ${n.spot.z.toFixed(1)}`;

function evening({ id, kind, name }, from, to) {
  const lay = M.makeLayout({ id, kind, name, area: 0 });
  const life = new M.InteriorLife();
  life.setLayout(lay);
  life.setHour(from);
  const camera = new M.THREE.PerspectiveCamera(60, 1.7, 0.1, 100);
  camera.position.set(lay.spawn.x, 1.7, lay.spawn.z);
  life.see(camera, M.makeCollider(lay));
  const last = new Map();
  const leaps = new Set(),
    snaps = new Set(),
    inside = new Set(),
    crowded = new Set(),
    idle = new Set();
  let walked = 0;
  for (let f = 0; f < 50 * FPS; f++) {
    const t = 40 + f / FPS;
    if (f === 10 * FPS) life.setHour(to);
    if (f === 13 * FPS) life.setHour(from);
    if (f === 17 * FPS) life.setHour(to);
    life.update(t, Math.max(0, 1 - ((t * 2.1) % 1) * 5));
    const drawn = life.active.filter((n) => n.dx !== undefined);
    for (const n of drawn) {
      const was = last.get(n);
      if (n.walk) walked++;
      if (was?.f === f - 1) {
        if (Math.hypot(n.dx - was.x, n.dy - was.y, n.dz - was.z) > STEP_M) leaps.add(who(n));
        if (Math.abs(Math.atan2(Math.sin(n.dyaw - was.yaw), Math.cos(n.dyaw - was.yaw))) > TURN) snaps.add(`${who(n)}: turns round`);
        for (const [i, k] of ANGLES.entries()) if (Math.abs(n.pose[k] - was.pose[i]) > TURN) snaps.add(`${who(n)}: ${k}`);
      }
      last.set(n, { f, yaw: n.dyaw, x: n.dx, y: n.dy, z: n.dz, pose: ANGLES.map((k) => n.pose[k]) });
      if (n.spot.act === "staff" && lay.solids.some((q) => n.dx > q.x0 && n.dx < q.x1 && n.dz > q.z0 && n.dz < q.z1)) inside.add(who(n));
    }
    if (f % 30) continue;
    const still = drawn.filter((n) => !n.walk && n.spot.seat === undefined && t - n.wasT > 1);
    for (const n of still) {
      if (n.spot.act !== "staff") continue;
      M.staffPose(atWork, t, n.seed, n.station);
      const [sin, cos] = [Math.sin(n.spot.yaw), Math.cos(n.spot.yaw)];
      const x = n.spot.x + cos * M.staffAside() - sin * n.station.ahead,
        z = n.spot.z - sin * M.staffAside() - cos * n.station.ahead;
      if (Math.hypot(n.dx - x, n.dz - z) > 0.01 || Math.abs(n.pose.shR - atWork.shR) > 0.01) idle.add(who(n));
    }
    for (const [i, a] of still.entries())
      for (const b of still.slice(i + 1))
        if (Math.abs(a.dy - b.dy) < 0.5 && Math.hypot(a.dx - b.dx, a.dz - b.dz) < 0.34) crowded.add(`${who(a)} and ${who(b)}`);
  }
  ok(!leaps.size, `${name}: nobody leaps from one frame to the next (${[...leaps].slice(0, 4).join("; ")})`);
  ok(!snaps.size, `${name}: nobody snaps into another pose (${[...snaps].slice(0, 4).join("; ")})`);
  ok(!inside.size, `${name}: staff stay out of the furniture (${[...inside].join("; ")})`);
  ok(!idle.size, `${name}: staff are at their work (${[...idle].join("; ")})`);
  ok(!crowded.size, `${name}: nobody stands inside somebody else (${[...crowded].slice(0, 4).join("; ")})`);
  return walked;
}

let walked = 0;
for (const [id, from, to] of [
  ["v0", 22, 19],
  ["v12", 22, 12],
  ["v17", 19, 22],
  ["v3", 21, 23],
  ["v18", 23, 5],
  ["v34", 20, 23],
])
  walked += evening(
    venues.find((v) => v.id === id),
    from,
    to,
  );
ok(walked > 0, "people came and went while this was watched");

{
  const lay = M.makeLayout({ id: "plain", kind: "bar", name: "Bar", area: 0 });
  const life = new M.InteriorLife();
  life.setLayout(lay);
  life.setHour(22);
  const camera = new M.THREE.PerspectiveCamera(60, 1.7, 0.1, 100);
  camera.position.set(lay.spawn.x, 1.7, lay.spawn.z);
  life.see(camera, M.makeCollider(lay));
  life.update(40, 0);
  life.setHour(12);
  let most = 0;
  for (let f = 0; f < 30 * FPS; f++) {
    life.update(40 + f / FPS, 0);
    const leaving = life.active.filter((n) => n.walk?.out && Math.hypot(n.dx - n.walk.x1, n.dz - n.walk.z1) < 0.3);
    most = Math.max(most, leaving.length);
  }
  ok(most === 1, `guests go out of the door one at a time (${most})`);
}

const PIZZA_M = 0.38;
for (const w of [4, 5, 6.3, 7.5, 9]) {
  const { root, anims, dispose } = M.buildInterior({
    ...M.makeLayout({ id: "plain", kind: "bar", name: "Bar", area: 0 }),
    rooms: [],
    solids: [],
    openings: [],
    platforms: [],
    props: [{ t: "pizzaLine", x: 0, z: 0, yaw: 0, y: 1.85, w }],
  });
  const mouth = w / 2 - 0.69;
  const at = (t) => {
    for (const a of anims) a({ t, lampT: t, dt: 0.05, beat: 0, bar: 0, songBar: 0 });
  };
  at(0);
  const start = root.children.map((o) => o.position.x);
  at(1);
  const moving = root.children.filter((o, i) => o.position.x !== start[i]);
  const box = new M.THREE.Box3();
  const reach = new M.THREE.Box3();
  for (let t = 0; t < 8; t += 0.05) {
    at(t);
    root.updateMatrixWorld(true);
    box.makeEmpty();
    for (const o of moving) box.expandByObject(o);
    reach.union(box);
  }
  const { min, max } = reach;
  ok(
    moving.length > 0 && min.x > -w / 2 && max.x < w / 2 && min.x < -mouth - PIZZA_M && max.x > mouth + PIZZA_M,
    `a ${w} m pizza belt starts over inside its ovens (${min.x.toFixed(2)} to ${max.x.toFixed(2)}, ovens open at ${mouth.toFixed(2)})`,
  );
  dispose();
}

if (bad) process.exit(1);
console.log("rooms in motion: ok");
