import { build } from "./helpers/build.mjs";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const W = ROOT + "public/world/";

// the world modules touch the browser at load; give them inert stand-ins
const noop = () => {};
globalThis.window = globalThis;
const gradient = () => ({ addColorStop: noop });
const ctx2d = () =>
  new Proxy(
    {},
    {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return gradient;
        return noop;
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    },
  );
globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: ctx2d }), addEventListener: noop };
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
export { Lifts, liftTowers, stationBuildingIds } from "./src/world/lifts.ts";
export { PisteExtras, onRunLine } from "./src/world/pistes.ts";
export { TOW_LEAN, TOW_LENGTH, TOW_ROPE, chairGeo, heldTow, onTowLine, towAt, towGeo, towKind } from "./src/world/liftShapes.ts";
export { liftStation } from "./src/world/spots.ts";
export { DrawnViews } from "./src/render/drawnViews.ts";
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

const stations = [];
for (const l of f.lifts) {
  if ((l.type !== "chair_lift" && l.type !== "gondola") || l.points.length < 2) continue;
  const half = M.liftStation(l.type).halfL;
  const hw = ((l.type === "gondola" ? 3.2 : 3.0) * 2 + 6) / 2;
  const n = l.points.length;
  for (const [name, a, b] of [
    ["bottom", l.points[0], l.points[1]],
    ["top", l.points[n - 1], l.points[n - 2]],
  ]) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    stations.push({ name: `${l.name} ${name}`, x: a[0], z: a[1], ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len, half, hw });
  }
}
ok(stations.length === 16, `the map has 16 open stations (${stations.length})`);
const at = (s, along, across) => [s.x + s.ux * along - s.uz * across, s.z + s.uz * along + s.ux * across];

const buried = [];
const uneven = [];
for (const s of stations) {
  const top = lifts.deckAt(s.x, s.z);
  let ground = -Infinity;
  for (let a = -s.half; a <= s.half; a += 0.5)
    for (let w = -s.hw; w <= s.hw; w += 0.5) {
      const [x, z] = at(s, a * 0.98, w * 0.98);
      ground = Math.max(ground, hf.heightAt(x, z));
      if (Math.abs(lifts.deckAt(x, z) - top) > 1e-6) uneven.push(`${s.name} (${a}, ${w})`);
    }
  if (top - ground < 0.3) buried.push(`${s.name} ${(top - ground).toFixed(2)} m`);
}
ok(!buried.length, `every deck's top stands at least 0.3 m over the highest ground under it${buried.length ? `: not ${buried.join(", ")}` : ""}`);
ok(!uneven.length, `people walk on a level deck top across the whole station${uneven.length ? `: not at ${uneven.slice(0, 4).join(", ")}` : ""}`);

let skirt = true,
  away = true;
for (const s of stations) {
  const top = lifts.deckAt(s.x, s.z);
  const [ex, ez] = at(s, -s.half - 0.25, 0);
  if (Math.abs(lifts.deckAt(ex, ez) - (top - 0.5)) > 1e-6) skirt = false;
  const [fx, fz] = at(s, -s.half - 1, 0);
  if (lifts.deckAt(fx, fz) !== -Infinity) away = false;
}
ok(skirt, "just past a deck's edge its surface slopes down to the snow");
ok(away, "a metre past a deck's edge the ground is the snow's own");

{
  const ropes = [];
  lifts.group.traverse(({ geometry: g }) => {
    if (!g?.attributes?.run) return;
    const { position, run } = g.attributes;
    for (let i = 0; i < position.count; i += 4) ropes.push([position.getX(i), position.getY(i), position.getZ(i), run.getX(i), run.getY(i), run.getZ(i)]);
  });
  const v = new M.THREE.Vector3();
  const offRope = () => {
    let nearest = Infinity;
    let off = 0;
    for (const [x, y, z, dx, dy, dz] of ropes) {
      const l = dx * dx + dz * dz;
      if (!l) continue;
      const t = Math.min(1, Math.max(0, ((v.x - x) * dx + (v.z - z) * dz) / l));
      const d = Math.hypot(x + dx * t - v.x, z + dz * t - v.z);
      if (d < nearest - 1e-6) [nearest, off] = [d, Math.abs(v.y - y - dy * t)];
    }
    return off;
  };
  for (const { data, spec, up, down, towers } of lifts.byId.values()) {
    if (spec.surface || !spec.carrier) continue;
    let most = 0;
    let atTower = 0;
    for (const line of [up, down])
      for (let s = 0; s < line.length; s++) {
        line.at(s, v);
        const off = offRope();
        most = Math.max(most, off);
        if (towers.some((t) => Math.hypot(t.x - v.x, t.z - v.z) < 8)) atTower = Math.max(atTower, off);
      }
    ok(most < 0.4, `the drawn rope of ${data.name} runs where its carriers hang all the way (${most.toFixed(2)} m off at most)`);
    ok(atTower < 0.15, `the drawn rope of ${data.name} passes over its towers where the carriers do (${atTower.toFixed(2)} m off at most)`);
  }
}

const crowded = [];
for (const b of f.buildings) {
  if (b.venueId) continue;
  for (const s of stations)
    for (const [x, z] of b.points) {
      const along = Math.abs((x - s.x) * s.ux + (z - s.z) * s.uz),
        across = Math.abs((z - s.z) * s.ux - (x - s.x) * s.uz);
      if (along <= s.half + 2.4 && across <= s.hw + 2.4) crowded.push(`${b.id} at ${s.name}`);
    }
}
ok(!crowded.length, `no map building stands within 2.4 m of a station deck${crowded.length ? `: ${[...new Set(crowded)].join(", ")}` : ""}`);
ok(
  stations.every((s) => lifts.nearDeck(...at(s, 0, s.hw + 0.9), 1) && !lifts.nearDeck(...at(s, 0, s.hw + 1.1), 1)),
  "nearDeck reaches exactly the asked distance past a deck's side",
);

{
  const { THREE } = M;
  const mine = new M.Lifts(hf, f, new M.GlowMap(meta.size / 2, 8), []);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 9000);
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 900 });
  sun.shadow.camera.updateProjectionMatrix();
  const views = new M.DrawnViews();
  const spot = new THREE.Vector3();
  const key = (a, i) => `${a[i * 16 + 12]},${a[i * 16 + 13]},${a[i * 16 + 14]}`;
  let missing = 0,
    inPicture = 0,
    inShade = 0,
    drawn = 0,
    whole = 0;
  for (const s of stations) {
    camera.position.set(s.x - s.ux * 30, lifts.deckAt(s.x, s.z) + 2, s.z - s.uz * 30);
    camera.lookAt(s.x, camera.position.y, s.z);
    sun.target.position.set(s.x, camera.position.y, s.z);
    sun.target.updateMatrixWorld();
    sun.position.copy(sun.target.position).add(new THREE.Vector3(400, 120, -150));
    mine.pick(views.take(camera, sun));
    for (const [kind, all] of mine.carriers) {
      const mesh = mine.group.getObjectByName(`lift-drawn-${kind}`);
      const got = new Set(Array.from({ length: mesh.count }, (_, i) => key(mesh.instanceMatrix.array, i)));
      const bubbles = mine.group.getObjectByName("chair-bubbles");
      const domes = new Set(Array.from({ length: bubbles.count }, (_, i) => key(bubbles.instanceMatrix.array, i)));
      const a = all.instanceMatrix.array;
      whole += all.count;
      drawn += mesh.count;
      for (let i = 0; i < all.count; i++) {
        spot.fromArray(a, i * 16 + 12);
        const seen = views.picture.containsPoint(spot);
        const shades = views.shade.containsPoint(spot);
        if (seen) inPicture++;
        if (shades && !seen) inShade++;
        if ((seen || shades) && !got.has(key(a, i))) missing++;
        if (kind === "bubble" && seen && !domes.has(key(a, i))) missing++;
      }
    }
  }
  ok(!missing && inPicture > 50 && inShade > 0, `every carrier in the picture or its shadow map is drawn (${inPicture} and ${inShade}, ${missing} missing)`);
  ok(drawn < (inPicture + inShade) * 1.05 && drawn < whole, `and few of the others (${drawn} of ${whole})`);
}

const freshLifts = () => new M.Lifts(hf, f, new M.GlowMap(meta.size / 2, 8), []);
const chairsOf = (l) =>
  [...l.carriers.values()].flatMap((im) =>
    Array.from({ length: im.count }, (_, i) => [im.instanceMatrix.array[i * 16 + 12], im.instanceMatrix.array[i * 16 + 14]]),
  );
const gaps = (a, b) => a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]));
const apart = (a, b) => gaps(a, b).filter((d) => d > 0.01).length;
const chair = f.lifts.find((l) => l.type === "chair_lift" && l.points.length >= 2);
const stoppedChairs = (l) => {
  const rt = l.byId.get(chair.id);
  const a = l.carriers.get(rt.spec.carrier).instanceMatrix.array;
  return Array.from({ length: rt.carrierCount }, (_, i) => [a[(rt.carrierStart + i) * 16 + 12], a[(rt.carrierStart + i) * 16 + 14]]);
};
const STEP_S = 0.25;
const EPOCH = 1.8e9;

function stop(seconds, { from = EPOCH, shared = true, again = false } = {}) {
  const mine = freshLifts();
  const theirs = freshLifts();
  let t = from;
  let fastest = 0;
  const run = (secs) => {
    for (let left = secs; left > 0; left -= STEP_S) {
      const was = stoppedChairs(mine);
      t += STEP_S;
      for (const l of [mine, theirs]) l.update(STEP_S, shared ? t : null);
      fastest = Math.max(fastest, ...gaps(was, stoppedChairs(mine)));
    }
  };
  run(2);
  fastest = 0;
  const before = chairsOf(mine);
  mine.stall(chair.id, true);
  run(seconds);
  const during = { moved: apart(before, chairsOf(mine)), off: apart(chairsOf(theirs), chairsOf(mine)) };
  mine.stall(chair.id, false);
  if (again) {
    run(5);
    mine.stall(chair.id, true);
    run(seconds);
    mine.stall(chair.id, false);
  }
  run(seconds);
  const midway = apart(chairsOf(theirs), chairsOf(mine));
  run(seconds * (again ? 8 : 4));
  return { during, midway, after: apart(chairsOf(theirs), chairsOf(mine)), fastest, total: before.length };
}

const online = stop(10);
ok(online.during.off > 0 && online.during.moved === online.total - online.during.off, "a stopped lift's chairs stand still while every other lift runs");
ok(online.midway > 0 && online.after === 0, `after a stop the chairs ease back to where everyone else sees them (${online.after} still apart)`);
ok(online.fastest <= 6.5 * STEP_S, `no chair jumps on the way back (at most ${(online.fastest / STEP_S).toFixed(1)} m/s)`);
ok(stop(10, { again: true }).after === 0, "a second stop during the catch-up ends in step too");
ok(stop(10, { from: 0, shared: false }).after === 0, "offline the chairs catch up with the lift's own clock");

{
  const mine = freshLifts();
  const theirs = freshLifts();
  mine.update(STEP_S, null);
  mine.stall(chair.id, true);
  mine.update(STEP_S, null);
  const before = stoppedChairs(mine);
  mine.update(STEP_S, EPOCH);
  ok(apart(before, stoppedChairs(mine)) === 0, "stopped chairs stay put when the player goes online");
  mine.stall(chair.id, false);
  let t = EPOCH;
  let fastest = 0;
  const loop = mine.loopLength(mine.byId.get(chair.id));
  for (const end = t + loop / 2 / 1.1; t < end; ) {
    const was = stoppedChairs(mine);
    t += STEP_S;
    mine.update(STEP_S, t);
    fastest = Math.max(fastest, ...gaps(was, stoppedChairs(mine)));
  }
  theirs.update(STEP_S, t);
  ok(apart(chairsOf(theirs), chairsOf(mine)) === 0 && fastest <= 6.5 * STEP_S, "and then ease into step with the other players");
}

{
  const mine = freshLifts();
  const theirs = freshLifts();
  const rt = mine.byId.get(chair.id);
  const loop = mine.loopLength(rt);
  mine.update(STEP_S, EPOCH);
  mine.stall(chair.id, true);
  let t = EPOCH + (loop - 20) / rt.spec.speed;
  mine.update(STEP_S, t);
  mine.stall(chair.id, false);
  for (let i = 0; i < 30 / STEP_S; i++) mine.update(STEP_S, (t += STEP_S));
  theirs.update(STEP_S, t);
  ok(apart(chairsOf(theirs), chairsOf(mine)) === 0, "chairs almost a whole lap behind wait for the others instead of chasing the lap");
}

{
  const mine = freshLifts();
  const other = f.lifts.find((l) => l.type === "chair_lift" && l !== chair);
  const two = [chair, other];
  const lag = (l) => mine.byId.get(l.id).lag;
  mine.update(STEP_S, null);
  for (const l of two) mine.stall(l.id, true);
  mine.update(1, null);
  const [a, b] = two.map(lag);
  mine.stall(chair.id, false);
  mine.update(1, null);
  ok(a > 0 && b > 0 && lag(chair) < a && lag(other) > b, "two lifts can stand still at once, and start one by one");
}

{
  const box = (g) => (g.computeBoundingBox(), g.boundingBox);
  for (const kind of ["tbar", "platter"]) {
    const bar = M.TOW_ROPE[kind] - Math.cos(M.TOW_LEAN) * M.TOW_LENGTH[kind];
    ok(bar > 0.6 && bar < 1.05, `the ${kind}'s seat pulls at the hip (${bar.toFixed(2)} m over the snow)`);
    const mesh = M.heldTow(kind);
    mesh.updateMatrixWorld(true);
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    ok(box(g).max.y > 3.5 && box(g).min.z < -1.5 && box(g).max.z > 0.1, `a rider's ${kind} reaches up and forwards to the rope`);
  }
  const facingDown = [];
  let snowOnFloor = 0;
  lifts.group.traverse((o) => {
    if (o.name !== "lift-stations" && o.name !== "gondoli-stations") return;
    const p = o.geometry.getAttribute("position").array;
    for (let i = 0; i < p.length; i += 9) {
      const y = p[i + 1];
      if (Math.abs(y - 0.186) > 0.001 || p[i + 4] !== y || p[i + 7] !== y) continue;
      const up = (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]);
      snowOnFloor++;
      if (up <= 0) facingDown.push(o.name);
    }
  });
  ok(
    snowOnFloor > 50 && !facingDown.length,
    `the snow trodden into the stations is seen from above (${snowOnFloor} triangles, ${facingDown.length} face down)`,
  );

  const drags = f.lifts.filter((l) => M.towKind(l.type) && l.points.length >= 2);
  ok(
    drags.length > 10 && drags.every((l) => M.towAt(f.lifts, l.points[0][0], l.points[0][1]) === M.towKind(l.type)),
    `at the bottom of each of the ${drags.length} drag lifts a friend is given that lift's own bar`,
  );
  const [x, z] = drags[0].points[0];
  ok(
    M.onTowLine(f.lifts, x, z, 1) && !M.onTowLine([chair], chair.points[0][0], chair.points[0][1], 5),
    "only a drag lift keeps its line clear, chairs pass overhead",
  );
  const full = M.chairGeo(true).getAttribute("position").count / 3,
    simple = M.chairGeo(false).getAttribute("position").count / 3;
  ok(simple < full && full <= 280, `a chair is ${full} triangles, ${simple} on low graphics`);
}

{
  M.liftTowers.length = 0;
  const mine = freshLifts();
  const ground = (x, z) => hf.heightAt(x, z);
  const extras = new M.PisteExtras(
    ground,
    f,
    new M.GlowMap(meta.size / 2, 8),
    [],
    (x, z, r) => mine.nearDeck(x, z, r),
    () => false,
    () => false,
  );
  const huts = [];
  mine.placeHuts(
    f.lifts,
    ground,
    () => false,
    (x, z, r) => M.onRunLine(f.pistes, x, z, r),
    (x, z, half) => huts.push([x, z, half]),
  );
  const RIDER_M = 0.35;
  const SEAT_M = { chair_lift: 1.1, gondola: 1 };
  const ways = [];
  for (const l of f.lifts) {
    if (l.points.length < 2) continue;
    const gap = mine.byId.get(l.id).spec.gap;
    const drag = M.towKind(l.type);
    const line = mine.path(l);
    for (const aside of drag ? [0] : [0, -2 * gap])
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const [ux, uz] = [(b.x - a.x) / len, (b.z - a.z) / len];
        ways.push({ name: l.name ?? l.id, x: a.x - uz * aside, z: a.z + ux * aside, ux, uz, len, half: drag ? RIDER_M : SEAT_M[l.type] });
      }
  }
  const inWay = (x, z, r) =>
    ways.filter((w) => {
      const along = (x - w.x) * w.ux + (z - w.z) * w.uz;
      const across = Math.abs((z - w.z) * w.ux - (x - w.x) * w.uz);
      return along > -r && along < w.len + r && across < r + w.half;
    });
  const hits = [];
  for (let i = 0; i < M.liftTowers.length; i += 3) {
    const [x, z, r] = M.liftTowers.slice(i, i + 3);
    for (const w of inWay(x, z, r)) hits.push(`${w.name} at ${x.toFixed(1)}, ${z.toFixed(1)} (${r} m wide)`);
  }
  ok(!hits.length, `no pylon, lamp pole, mast or gate post stands in a passenger's way${hits.length ? `: ${hits.slice(0, 6).join("; ")}` : ""}`);
  const crossed = huts.filter(([x, z, half]) => inWay(x, z, half).length);
  ok(huts.length > 20 && !crossed.length, `nobody is pulled through any of the ${huts.length} attendants' huts (${crossed.length})`);
  const onRuns = huts.filter(([x, z, half]) => M.onRunLine(f.pistes, x, z, half));
  ok(!onRuns.length, `and nobody who skis down the middle of a run meets one (${onRuns.map((h) => h.slice(0, 2).map(Math.round)).join("; ")})`);
  const at = extras.group.getObjectByName("piste-markers").instanceMatrix.array;
  let marked = 0;
  for (let i = 0; i < at.length; i += 16) if (M.onTowLine(f.lifts, at[i + 12], at[i + 14], RIDER_M)) marked++;
  ok(at.length > 16000 && !marked, `no marker pole stands in a drag lift's track (${marked})`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
