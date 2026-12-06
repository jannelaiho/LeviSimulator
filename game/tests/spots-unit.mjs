// Node unit checks for where interactions are offered (src/world/spots.ts, src/interiors/counterFaces.ts): the zone
// maths (in front yes, beside, behind and through a wall no, a lift's deep approach, facing, hysteresis), then the
// whole world built from public/world as the game builds it at load: every lift entrance, ticket booth, rental hut
// and room counter has a spot a person can stand at (on open ground or floor, not inside a solid).
//   node tests/spots-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency). The world
// modules draw into canvases while they build; a do-nothing canvas stands in, since only placement is checked.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;

const ctx2d = () =>
  new Proxy(
    {},
    {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (k === "measureText") return (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
        if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return () => ({ addColorStop() {} });
        return () => {};
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    },
  );
const noop = () => {};
globalThis.document = {
  createElement: (n) =>
    n === "canvas"
      ? { width: 1, height: 1, style: {}, getContext: ctx2d, toDataURL: () => "", addEventListener: noop }
      : { style: {}, appendChild: noop, addEventListener: noop },
  querySelector: () => null,
  body: { appendChild: noop },
  addEventListener: noop,
};
globalThis.window = globalThis;
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.requestAnimationFrame = () => 0;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.screen = { width: 1920, height: 1080 };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.matchMedia = () => ({ matches: false });
globalThis.Image = class {};

const out = await build({
  stdin: {
    contents: `
export * from "./src/world/spots.ts";
export { pointSpot, pointReach } from "./src/interiors/counterFaces.ts";
export { makeLayout, makeCollider } from "./src/interiors/layout.ts";
export { Heightfield, buildTerrain } from "./src/world/terrain.ts";
export { WorldQueries } from "./src/world/queries.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Town } from "./src/world/town.ts";
export { XcTracks } from "./src/world/xcTracks.ts";
export { Yards } from "./src/world/yards.ts";
export { Props } from "./src/world/props.ts";
export { setSolidSink, collideDyn } from "./src/world/thinSolids.ts";
export { KeepClear } from "./src/world/keepClear.ts";
export { placeHuts } from "./src/player/skiHire.ts";
export { TuikkuSite } from "./src/world/tuikku.ts";
export { XC_ENABLED, TUIKKU_ENABLED } from "./src/flags.ts";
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

// ---- the zone maths: a counter at the origin facing +z, 2 m wide
{
  const sp = M.makeSpot({ kind: "counter", ref: "t", name: "t", room: "", x: 0, z: 0, nx: 0, nz: 1, half: 1, depth: 1.7, back: 0.35, aim: M.ANY_FACING });
  ok(Math.abs(sp.yaw - 0) < 1e-9 && sp.id === "counter:t", "a spot facing +z is used by someone facing -z (yaw 0)");
  ok(M.inSpot(sp, 0, 0.8) && M.inSpot(sp, 0.9, 1.5) && M.inSpot(sp, 0, -0.3), "in front of the counter, along it and leaning over it: yes");
  ok(!M.inSpot(sp, 1.6, 0.5) && !M.inSpot(sp, -1.6, 0.5), "beside the counter: no");
  ok(!M.inSpot(sp, 0, -0.8) && !M.inSpot(sp, 0, -2), "behind the counter (the staff side, the far side of the wall): no");
  ok(!M.inSpot(sp, 0, 2.5), "across the room: no");
  ok(M.spotDistance(sp, 0.5, 1) === 1 && M.spotDistance(sp, 2, 0) === 1, "distance is to the face");
  const st = M.spotStand(sp, 0.8);
  ok(M.inSpot(sp, st.x, st.z) && st.yaw === sp.yaw, "the stand point is inside, facing the counter");
}

// ---- a lift entrance: deep along the queue, narrow across, faced
{
  const lift = {
    id: "L",
    name: "Test chair",
    type: "chair_lift",
    points: [
      [0, 0],
      [0, -100],
    ],
  };
  const sp = M.liftEntrySpot(lift);
  const st = M.liftStation("chair_lift");
  // up the line is -z, so the queue is towards +z; the station's downhill face is halfL below the line's start
  ok(Math.abs(sp.z - st.halfL) < 1e-9 && sp.nz === 1, `the entrance is the station's downhill face (${st.halfL} m below the line's start)`);
  const faceUp = 0; // forward (-sin 0, -cos 0) = -z: towards the station
  const r = (x, z, yaw = faceUp, view = null) => M.spotOffers(sp, x, z, yaw, view, false);
  ok(r(0, st.halfL + 2) && r(0, st.halfL + 15) && r(2, st.halfL + 8), "in the queue, facing the station: yes, 15 m out too (a skier arriving at speed)");
  ok(!r(0, st.halfL + st.depth + 1), "past the end of the run-in: no");
  ok(!r(st.half + 1, st.halfL + 5), "beside the queue: no");
  ok(!r(7, 0) && !r(-7, 0) && !r(0, -st.halfL - 2), "beside the station building and behind it: no");
  ok(!r(0, 3), "through the station's walls (inside it, past the entrance): no");
  ok(!r(0, st.halfL + 8, Math.PI), "in the queue facing away: no");
  ok(r(0, st.halfL + 8, Math.PI, 0), "facing away but looking at the station with the camera: yes");
  ok(r(0, st.halfL + 0.5, Math.PI), "right at the gate: whichever way you face");
  ok(M.spotOffers(sp, 0, st.halfL + 8, Math.PI, null, true), "the shown lift stays while you turn round in the queue");
  ok(r(0, st.halfL + 8, Math.PI / 2) && r(0, st.halfL + 8, -Math.PI / 2), "stopped side-on in the queue (a hockey stop): yes");
  ok(M.spotOffers(sp, 0, st.halfL + 8, Math.PI, null, false, true), "sliding into the queue backwards (moving): yes, no facing asked");
  // a skier slides in backwards, then stops with their back to the station: the prompt came on the way in and stays
  const reach = new M.SpotReach(() => [sp]);
  ok(
    reach.pick(0, st.halfL + st.depth - 1, Math.PI, null, true) === sp && reach.pick(0, st.halfL + 6, Math.PI, null, false) === sp,
    "arrived backwards and stopped facing away: the lift stays offered",
  );
  const fresh = new M.SpotReach(() => [sp]);
  ok(
    fresh.pick(0, st.halfL + 6, Math.PI, null, false) === null,
    "walked in backwards slowly and standing with the back to it: not until you turn (or step to the gate)",
  );
  // a building over the face pushes the entrance out; one across the queue ends the queue there
  const moved = M.liftEntrySpot(lift, (x, z) => z > st.halfL - 1 && z < st.halfL + 2 && Math.abs(x) < 5);
  ok(moved.z > st.halfL + 1 && moved.z <= st.halfL + 2 && moved.depth === sp.depth, "a building at the station's face: the entrance moves out to its edge");
  const cut = M.liftEntrySpot(lift, (x, z) => z > st.halfL + 9 && Math.abs(x) < 5);
  ok(cut.z === sp.z && cut.depth > 8 && cut.depth < 10, `a building across the queue: the zone ends there (${cut.depth} m)`);
  const small = M.liftEntrySpot({ ...lift, type: "t-bar" });
  ok(small.half < sp.half && small.depth < sp.depth, "a surface lift's entrance is narrower and shorter than a chairlift's");
  // the worst case: a gondola (the longest station, the widest queue) with a building pushing its entrance out
  // as far as it goes; every corner of the held zone is inside the sim's boarding distance of the up line's start
  const gst = M.liftStation("gondola");
  const gon = M.liftEntrySpot({ ...lift, type: "gondola" }, (x, z) => z > gst.halfL - 1 && z < gst.halfL + 5.6 && Math.abs(x) < 6);
  let gFar = 0;
  for (const d of [-M.LIFT_SLACK, gon.depth + M.LIFT_SLACK])
    for (const w of [-1, 1]) gFar = Math.max(gFar, Math.hypot(w * (gon.half + M.LIFT_SLACK) - 3.2, gon.z + d));
  ok(gon.z > gst.halfL + 5 && gon.depth === gst.depth, `a gondola's entrance pushed out by a building (${(gon.z - gst.halfL).toFixed(1)} m)`);
  ok(gFar <= M.LIFT_BOARD_M, `its held zone's farthest corner is inside the sim's boarding distance (${gFar.toFixed(1)} of ${M.LIFT_BOARD_M.toFixed(1)} m)`);
  ok(M.LIFT_BOARD_M > M.liftReachMax() && M.LIFT_BOARD_M < 45, `the sim's boarding distance covers the farthest entrance (${M.LIFT_BOARD_M.toFixed(1)} m)`);
}

// ---- hysteresis: the shown spot keeps a margin, a new one must be fully inside
{
  const a = M.makeSpot({ kind: "machine", ref: "a", name: "a", room: "", x: 0, z: 0, nx: 0, nz: 1, half: 0.6, depth: 1.4, back: 0.3, aim: M.ANY_FACING });
  const b = M.makeSpot({ kind: "machine", ref: "b", name: "b", room: "", x: 3, z: 0, nx: 0, nz: 1, half: 0.6, depth: 1.4, back: 0.3, aim: M.ANY_FACING });
  const reach = new M.SpotReach(() => [a, b]);
  ok(reach.pick(0, 1.6, 0) === null, "just outside the zone: nothing");
  ok(reach.pick(0, 1.3, 0) === a, "step in: the machine");
  ok(reach.pick(0, 1.6, 0) === a && reach.pick(0.9, 1.0, 0) === a, "a little past the edge: it stays (no flicker)");
  ok(reach.pick(0, 2.1, 0) === null, "well past the edge: gone");
  ok(reach.pick(0, 1.6, 0) === null, "and coming back to the edge: not yet");
  ok(reach.pick(3, 1, 0) === b && reach.pick(0, 1, 0) === a, "the nearest machine you stand at");
}

// ---- a room's counter: found from the room's solids, served on the customer side only
{
  const lay = {
    id: "room",
    solids: [{ x0: -3, z0: -0.375, x1: 3, z1: 0.375 }],
  };
  const pt = { kind: "bar", x: 0, z: 0.85 + 0, r: 3, label: "Order at the bar" };
  const sp = M.pointSpot(lay, pt, 0);
  ok(!!sp && sp.nz === 1 && Math.abs(sp.z - 0.375) < 1e-9 && sp.half > 3, "the bar's customer side is the solid's side the point stands in front of");
  pt.spot = sp;
  ok(M.pointReach(pt, 0, 1.2) && M.pointReach(pt, 2.8, 1.0), "at the bar, at either end of it: yes");
  ok(!M.pointReach(pt, 0, -1.2) && !M.pointReach(pt, 2, -1), "behind the bar (the bartender's side): no");
  ok(!M.pointReach(pt, 0, 3.0), "across the room: no");
  const far = { kind: "bar", x: 0, z: 5, r: 3, label: "x" };
  ok(M.pointSpot(lay, far, 1) === null, "no solid close by: the point keeps its circle");
}

// ---- the whole world, built as world/index.ts and main.ts build it
{
  const W = ROOT + "public/world/";
  const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
  const f = JSON.parse(readFileSync(W + "features.json", "utf8"));
  const hb = readFileSync(W + meta.heightFile);
  const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
  const terrain = M.buildTerrain(hf, { image: {} }, 2);
  const q = new M.WorldQueries(f, meta.size / 2);
  q.groundAt = (x, z) => hf.heightAt(x, z);
  M.setSolidSink((x, z, r) => q.addCircle(x, z, r));
  const glow = new M.GlowMap(meta.size / 2, 8);
  const lights = [];
  const info = console.info;
  console.info = noop;
  const town = new M.Town(hf, f, q, glow, lights, terrain.uniforms);
  // the panorama restaurant's deck, stairs and racks are solids the lift and hut spots must stay clear of
  const tuikku = M.TUIKKU_ENABLED ? M.TuikkuSite.create(hf, f, q, glow, lights, terrain.uniforms, town.group) : null;
  const xc = M.XC_ENABLED ? new M.XcTracks(hf, f, glow, lights, terrain.uniforms, terrain.heightTex, terrain.detailTex) : null;
  if (xc)
    for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
      l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
  for (const l of f.lifts) if (l.points.length >= 2) M.interactionSpots.add(M.liftEntrySpot(l, (x, z) => q.nearBuilding(x, z, 0.3)));
  const keepClear = new M.KeepClear();
  keepClear.doors(town.doors, f.venues);
  const props = new M.Props(hf, f, q, town, glow, lights, terrain.uniforms, keepClear);
  new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
  props.finishOpenYards();
  if (tuikku) props.avoid.push(...tuikku.clear);
  const world = {
    meta,
    features: f,
    stats: { square: props.square },
    heightAt: (x, z) => hf.heightAt(x, z),
    isOnRoad: (x, z) => q.isOnRoad(x, z),
    pisteAt: (x, z) => q.pisteAt(x, z),
    collide: (p, r, fy) => q.collide(p, r, fy),
    placement: {
      occHit: (x, z, r) => props.occ.hit(x, z, r),
      obstacleNear: (x, z, r) => q.obstacleNear(x, z, r),
      nearBuilding: (x, z, m) => q.nearBuilding(x, z, m),
      roadEdge: (x, z) => q.nearestRoad(x, z)?.edge ?? Number.POSITIVE_INFINITY,
      addBox: (x, z, hw, hd, yaw, h, ck) => q.addBox(x, z, hw, hd, yaw, h, ck),
    },
    keepClear,
  };
  M.placeHuts(world);
  console.info = info;

  /** a person can stand here: no building, no solid pushes them, and the ground is walkable */
  const standable = (x, z) => {
    if (q.nearBuilding(x, z, 0.05)) return false;
    const p = { x, y: hf.heightAt(x, z), z };
    if (q.collide(p, 0.3, p.y) || M.collideDyn(p, 0.3, p.y)) return false;
    const h = (a, b) => hf.heightAt(a, b);
    return Math.abs(h(x + 0.5, z) - h(x - 0.5, z)) < 0.6 && Math.abs(h(x, z + 0.5) - h(x, z - 0.5)) < 0.6;
  };
  /** the spot can be used on foot: a standable point in its zone near the face, in its middle or off to a side */
  const usable = (sp) => {
    for (const d of [0.6, 1.0, 1.4])
      for (const s of [0, -0.5, 0.5, -0.9, 0.9]) {
        const x = sp.x + sp.nx * d - sp.nz * s * sp.half,
          z = sp.z + sp.nz * d + sp.nx * s * sp.half;
        if (M.inSpot(sp, x, z) && standable(x, z)) return true;
      }
    return false;
  };
  const kinds = (k) => M.interactionSpots.all().filter((s) => s.kind === k && !s.room);
  const lifts = kinds("lift");
  ok(lifts.length === f.lifts.filter((l) => l.points.length >= 2).length, `every lift has an entrance (${lifts.length})`);
  const plain = new Map(f.lifts.filter((l) => l.points.length >= 2).map((l) => [l.id, M.liftEntrySpot(l)]));
  const shifted = lifts.filter((s) => Math.hypot(s.x - plain.get(s.ref).x, s.z - plain.get(s.ref).z) > 0.01).map((s) => s.name);
  const short = lifts.filter((s) => s.depth < plain.get(s.ref).depth).map((s) => `${s.name} ${s.depth} m`);
  // every corner of every lift's zone, with the shown lift's slack, is within the sim's boarding distance of the
  // start of the up line (the line offset to the right of travel, as src/world/lifts.ts lays it)
  const gapOf = { gondola: 3.2, chair_lift: 3.0, "t-bar": 1.6, drag_lift: 1.6, platter: 1.2, magic_carpet: 0 };
  const farLifts = [];
  let farthest = 0;
  for (const s of lifts) {
    const l = f.lifts.find((x) => x.id === s.ref);
    const [[ax, az], [bx, bz]] = l.points;
    const len = Math.hypot(bx - ax, bz - az),
      g = gapOf[l.type] ?? 2;
    const ux = ax + (-(bz - az) / len) * g,
      uz = az + ((bx - ax) / len) * g;
    for (const d of [-M.LIFT_SLACK, s.depth + M.LIFT_SLACK])
      for (const w of [-1, 1]) {
        const a = (s.half + M.LIFT_SLACK) * w;
        const dist = Math.hypot(s.x + s.nx * d - s.nz * a - ux, s.z + s.nz * d + s.nx * a - uz);
        farthest = Math.max(farthest, dist);
        if (dist > M.LIFT_BOARD_M) farLifts.push(`${s.name} ${dist.toFixed(1)} m`);
      }
  }
  ok(
    farLifts.length === 0,
    `every lift's whole entrance zone is inside the sim's boarding distance (farthest ${farthest.toFixed(1)} of ${M.LIFT_BOARD_M.toFixed(1)} m)${farLifts.length ? `: not ${farLifts.join(", ")}` : ""}`,
  );
  ok(shifted.length <= 4 && short.length <= 6, `few entrances needed moving (${shifted.join(", ") || "none"}) or shortening (${short.join(", ") || "none"})`);
  const liftBad = lifts.filter((s) => !usable(s)).map((s) => s.name);
  ok(liftBad.length === 0, `every lift entrance can be stood at${liftBad.length ? `: not ${liftBad.join(", ")}` : ""}`);
  // the queue in front of the entrance is open ground most of the way out, so a skier can come in along it
  const runBad = lifts
    .filter((s) => {
      let free = 0,
        n = 0;
      for (let d = 1; d < s.depth; d += 1, n++) if (standable(s.x + s.nx * d, s.z + s.nz * d)) free++;
      return free < n * 0.7;
    })
    .map((s) => s.name);
  ok(runBad.length === 0, `every lift's approach is open ground${runBad.length ? `: not ${runBad.join(", ")}` : ""}`);
  const booths = kinds("booth");
  ok(booths.length >= 3, `ticket booths have a window spot (${booths.length})`);
  ok(booths.every(usable), "every ticket booth window can be stood at");
  const huts = kinds("hut");
  ok(huts.length >= 4, `rental huts have a counter spot (${huts.length})`);
  ok(huts.every(usable), "every rental hut counter can be stood at");
  // the hut's own body is behind its counter: its centre is not in the zone, nor its back or its ends
  ok(
    huts.every((s) => !M.inSpot(s, s.x - s.nx * 1.5, s.z - s.nz * 1.5) && !M.inSpot(s, s.x - s.nz * 3.4, s.z + s.nx * 3.4)),
    "no rental hut is served from inside, behind or beside it",
  );

  // rooms: every bar, counter and coat check has its customer side, and someone can stand there
  const polyArea = (pts) => {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    return Math.abs(a / 2);
  };
  let counters = 0;
  const noFace = [],
    noStand = [],
    behind = [];
  let oldBehind = 0;
  for (const v of f.venues) {
    const b = f.buildings.find((q) => q.venueId === v.id);
    const lay = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: b ? polyArea(b.points) : 0, own: /your hotel/i.test(v.name) });
    const col = M.makeCollider(lay);
    lay.points.forEach((p, i) => {
      if (p.kind !== "bar" && p.kind !== "counter" && p.kind !== "coat") return;
      counters++;
      const sp = p.spot;
      if (!sp) return noFace.push(`${v.name}: ${p.label}`);
      let can = false;
      for (const d of [0.5, 0.8, 1.2])
        for (const s of [0, -0.5, 0.5]) {
          const x = sp.x + sp.nx * d - sp.nz * s * sp.half,
            z = sp.z + sp.nz * d + sp.nx * s * sp.half;
          const pos = { x, z };
          if (M.inSpot(sp, x, z) && !col.collide(pos, 0.25)) can = true;
        }
      if (!can) noStand.push(`${v.name}: ${p.label}`);
      // a point behind the counter that the old circle around the point still reached: the spot does not
      const ahead = (p.x - sp.x) * sp.nx + (p.z - sp.z) * sp.nz;
      const t = p.r - ahead - 0.05;
      if (t > M.COUNTER_LEAN_M + 0.05) {
        const bx = p.x - sp.nx * (ahead + t),
          bz = p.z - sp.nz * (ahead + t);
        if (Math.hypot(bx - p.x, bz - p.z) <= p.r) oldBehind++;
        if (M.pointReach(p, bx, bz)) behind.push(`${v.name}: ${p.label}`);
      }
      void i;
    });
  }
  ok(counters > 40, `room counters found (${counters})`);
  ok(noFace.length === 0, `every room counter has a customer side${noFace.length ? `: not ${noFace.join("; ")}` : ""}`);
  ok(noStand.length === 0, `every room counter can be stood at${noStand.length ? `: not ${noStand.join("; ")}` : ""}`);
  ok(oldBehind > 10, `the old circle reached behind the counter at many counters (${oldBehind})`);
  ok(behind.length === 0, `no room counter is served from behind${behind.length ? `: ${behind.join("; ")}` : ""}`);

  // Tuikkuu: the way in from the snow, and inside where a guest stands at its counters and its door
  if (tuikku) {
    const v = f.venues.find((x) => x.id === "v22");
    // straight out from the door's wall (the fire baskets and the ski rack stand to either side of this line)
    const door = town.doors.find((d) => d.venue?.id === v.id);
    const out = [1.2, 1.6, 2.4].map((d) => [d, door.x + door.nx * d, door.z + door.nz * d]);
    const stood = out.filter(([, x, z]) => standable(x, z)).map(([d]) => d);
    ok(stood.length === 3, `Tuikkuu's door can be walked up to straight on (open ground ${stood.join(", ")} m out)`);
    const b = f.buildings.find((x) => x.venueId === v.id);
    const lay = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: b ? polyArea(b.points) : 0 });
    const col = M.makeCollider(lay);
    const serves = lay.points.filter((p) => p.kind === "bar" || p.kind === "counter");
    const wrong = serves
      .filter((p) => {
        const sp = p.spot;
        if (!sp) return true;
        const front = (d) => ({ x: p.x + sp.nx * d, z: p.z + sp.nz * d });
        const back = { x: sp.x - sp.nx * 0.6, z: sp.z - sp.nz * 0.6 };
        // offered where the guest stands (the point itself, and a step back from it), not from behind the counter
        return !M.pointReach(p, p.x, p.z) || !M.pointReach(p, front(0.5).x, front(0.5).z) || M.pointReach(p, back.x, back.z) || col.collide(front(0.3), 0.25);
      })
      .map((p) => p.label);
    ok(
      serves.length === 3 && wrong.length === 0,
      `Tuikkuu's ${serves.length} counters are offered in front of them and not behind${wrong.length ? `: not ${wrong.join("; ")}` : ""}`,
    );
    const exit = lay.points.find((p) => p.kind === "exit");
    ok(
      !!exit && M.pointReach(exit, exit.x, exit.z - 0.6) && !col.collide({ x: exit.x, z: exit.z - 0.6 }, 0.25),
      "Tuikkuu's door is offered a step inside it, on open floor",
    );
  }
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
