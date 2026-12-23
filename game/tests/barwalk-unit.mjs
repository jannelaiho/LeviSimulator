import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `
export { Heightfield, buildTerrain } from "./src/world/terrain.ts";
export { WorldQueries } from "./src/world/queries.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Town } from "./src/world/town.ts";
export { XcTracks, LIFT as XC_LIFT } from "./src/world/xcTracks.ts";
export { Yards } from "./src/world/yards.ts";
export { RoadSurface } from "./src/world/roads.ts";
export { SlopeJumps } from "./src/world/slopeJumps.ts";
export { Props } from "./src/world/props.ts";
export { setSolidSink, collideDyn } from "./src/world/thinSolids.ts";
export { KeepClear } from "./src/world/keepClear.ts";
export { buildPlaces } from "./src/events/places.ts";
export { barWalk, barMember, barExit, exitTime, planExits, roundTime, STAG, ENTOURAGE } from "../places/levi/content/events/barWalk.ts";
export { livePos, polttaritAt, entourageAt } from "./src/events/rules.ts";
export { herdAt } from "./src/events/herd.ts";
export { dayPlan, blackoutLevel } from "./src/events/schedule.ts";
export { Walls } from "./src/npc/walls.ts";
export { dogAt, realSecs, TEAM_SIZE } from "./src/huskyrun/sim.ts";

`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const BODY = 0.3;
const STEP = 0.05;
/** metres per game minute (a game minute is two real seconds) */
const FASTEST = 6 / 0.5; // 6 m per real second, at TIME_SCALE 0.5 (src/sim/timeScale.ts)

const GROUPS = [
  ["the polttarit", "STAG"],
  ["the celebrity and the fans", "ENTOURAGE"],
];

function walkRound(B, T, walls) {
  const o = [0, 0, 0, 0, 0, 0];
  const px = new Float64Array(T.n),
    pz = new Float64Array(T.n);
  const inWall = [];
  let fastest = 0,
    n = 0;
  const cycle = M.roundTime(B, T);
  for (let t = 0; t <= cycle + STEP; t += STEP)
    for (let i = 0; i < T.n; i++) {
      M.barMember(B, T, 0, t, i, o);
      n++;
      if (walls.blocked(o[0], o[1], BODY) >= 0) inWall.push({ t, i, x: o[0], z: o[1] });
      if (t > 0) fastest = Math.max(fastest, Math.hypot(o[0] - px[i], o[1] - pz[i]) / STEP);
      px[i] = o[0];
      pz[i] = o[1];
    }
  return { inWall, fastest, n };
}
function wallDist(buildings, x, z) {
  let best = Infinity;
  for (const b of buildings) {
    const P = b.points;
    let inside = false,
      d = Infinity;
    for (let k = 0, j = P.length - 1; k < P.length; j = k++) {
      const [ax, az] = P[j],
        [bx, bz] = P[k];
      if (bz > z !== az > z && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
      const dx = bx - ax,
        dz = bz - az,
        l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      d = Math.min(d, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    best = Math.min(best, inside ? -d : d);
  }
  return best;
}
const STOP_ROOM = 4.05;
const where = (l) =>
  l
    .slice(0, 4)
    .map((s) => `member ${s.i} at ${s.x.toFixed(1)},${s.z.toFixed(1)} (${s.t.toFixed(2)} min)`)
    .join("; ");

{
  const box = (x0, z0, x1, z1) => ({
    points: [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ],
  });
  const world = {
    features: {
      buildings: [box(20, 0.8, 60, 12), box(20, -12, 60, -0.8), box(-10, 8, 0, 20), box(80, 8, 90, 20)],
      roads: [
        {
          id: "r",
          kind: "street",
          width: 3,
          points: [
            [-20, 0],
            [0, 0],
            [20, 0],
            [40, 0],
            [60, 0],
            [80, 0],
            [100, 0],
          ],
        },
      ],
    },
  };
  const B = M.barWalk(world, [
    [-5, 5],
    [85, 5],
  ]);
  const walls = new M.Walls(world);
  ok(
    B.stops.every((s) => wallDist(world.features.buildings, s[0], s[1]) >= STOP_ROOM),
    `each stop has ${STOP_ROOM} m clear of the buildings all round (${B.stops.map((s) => s.map((v) => v.toFixed(1)).join(",")).join(" ")})`,
  );
  ok(
    B.legs.every((l) => l.pts.some((p) => Math.abs(p[1]) < 0.01 && p[0] > 20 && p[0] < 60)),
    "the way runs down the street between the buildings",
  );
  ok(
    B.left[0].some((v) => v === 0) && B.right[0].some((v) => v === 0) && B.left[0].some((v) => v === 1),
    "the file closes up to walk single file between the buildings and spreads out again",
  );
  for (const [name, key] of GROUPS) {
    const r = walkRound(B, M[key], walls);
    ok(
      r.inWall.length === 0,
      `${name}: nobody touches a wall on the narrow street (${r.n} samples)${r.inWall.length ? `: ${r.inWall.length}, ${where(r.inWall)}` : ""}`,
    );
    ok(r.fastest < FASTEST, `${name}: nobody jumps, fastest ${r.fastest.toFixed(2)} m per game minute`);
  }
}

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
  const xc = new M.XcTracks(hf, f, glow, lights, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
    l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
  const keepClear = new M.KeepClear();
  keepClear.doors(town.doors, f.venues);
  const props = new M.Props(hf, f, q, town, glow, lights, terrain.uniforms, keepClear);
  new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
  props.finishOpenYards();
  const roads = new M.RoadSurface(hf, f, q, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  for (const t of xc.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, M.XC_LIFT);
  const jumps = new M.SlopeJumps(hf, f, (x, z, r) => q.obstacleNear(x, z, r));
  const world = {
    meta,
    features: f,
    stats: { square: props.square },
    heightAt: (x, z) => hf.heightAt(x, z) + jumps.bump(x, z) + roads.deck.at(x, z),
    normalAt: (x, z, o) => hf.normalAt(x, z, o),
    pisteAt: (x, z) => q.pisteAt(x, z),
    isOnRoad: (x, z) => q.isOnRoad(x, z),
    collide: (p, r, fy) => {
      let hit = q.collide(p, r, fy);
      if (r <= 3 && M.collideDyn(p, r, fy)) {
        q.collide(p, r, fy);
        hit = true;
      }
      return hit;
    },
    placement: {
      occHit: (x, z, r) => props.occ.hit(x, z, r),
      obstacleNear: (x, z, r) => q.obstacleNear(x, z, r),
      nearBuilding: (x, z, m) => q.nearBuilding(x, z, m),
      roadEdge: (x, z) => q.nearestRoad(x, z)?.edge ?? Number.POSITIVE_INFINITY,
      addBox: (x, z, hw, hd, yaw, h, ck) => q.addBox(x, z, hw, hd, yaw, h, ck),
    },
    keepClear,
  };
  const places = M.buildPlaces(world);
  console.info = info;
  const airportDoorGap = Math.min(...world.features.venues.map((v) => Math.hypot(v.door[0] - places.airport[0], v.door[1] - places.airport[1])));
  ok(airportDoorGap > 6, `no venue door takes E from the airport errands (nearest ${airportDoorGap.toFixed(1)} m away)`);
  const B = places.barWalk;
  const walls = new M.Walls(world);
  ok(B.stops.length === places.barRoute.length && B.stops.length >= 4, `a stop at each bar on the round (${B.stops.length})`);
  ok(
    B.legs.every((l) => l.pts.length > 3),
    `every leg goes by road (${B.legs.map((l) => `${l.total.toFixed(0)} m`).join(", ")})`,
  );
  ok(
    B.stops.every((s, i) => Math.hypot(s[0] - places.barRoute[i][0], s[1] - places.barRoute[i][1]) < 12),
    "each stop is near its bar's door",
  );
  const room = B.stops.map((s) => wallDist(f.buildings, s[0], s[1]));
  ok(
    room.every((d) => d >= STOP_ROOM),
    `each stop has ${STOP_ROOM} m clear of the buildings all round (nearest wall ${Math.min(...room).toFixed(2)} m)`,
  );
  for (const [name, key] of GROUPS) {
    const r = walkRound(B, M[key], walls);
    ok(
      r.inWall.length === 0,
      `${name}: nobody inside a building over the whole round (${r.n} samples)${r.inWall.length ? `: ${r.inWall.length}, ${where(r.inWall)}` : ""}`,
    );
    ok(r.fastest < FASTEST, `${name}: nobody jumps, fastest ${r.fastest.toFixed(2)} m per game minute`);
  }

  // on its own way to its ring place, never through a wall, the celebrity or anyone already standing in place
  const E = M.ENTOURAGE;
  ok(M.exitTime(B, E, 0) === -1, "before the ways out are planned, nobody comes out of a door");
  const tPlan = performance.now();
  M.planExits(B, E);
  console.log(`planning the ways out of ${B.stops.length} bars took ${(performance.now() - tPlan).toFixed(1)} ms`);
  const SPOT = 0.8;
  const o4 = [0, 0, 0, 0],
    o6 = [0, 0, 0, 0, 0, 0];
  const exits = B.doors.filter((d) => d).length;
  let planned = 0,
    exitHits = 0,
    exitLong = 0,
    throughStar = 0,
    throughFan = 0,
    nearest = Infinity;
  const state = new Int8Array(E.n);
  const spots = [];
  for (let k = 0; k < B.stops.length; k++) {
    if (!B.doors[k]) continue;
    const time = M.exitTime(B, E, k);
    if (time < 0) continue;
    planned++;
    for (let i = 0; i < E.n; i++) {
      M.barMember(B, E, k, 0.5, i, o6);
      spots[i] = [o6[0], o6[1]];
    }
    state.fill(0);
    for (let t = 0; t <= time + 0.5; t += 0.02) {
      for (let i = 0; i < E.n; i++) state[i] = M.barExit(B, E, k, i, t, o4) === 2 ? 2 : state[i];
      for (let i = 0; i < E.n; i++) {
        const r = M.barExit(B, E, k, i, t, o4);
        if (r !== 1) continue;
        const fromDoor = Math.hypot(o4[0] - B.doors[k][0], o4[1] - B.doors[k][1]);
        if (fromDoor > 0.5 && walls.blocked(o4[0], o4[1], BODY) >= 0) exitHits++;
        for (let j = 0; j < E.n; j++) {
          if (j === i || state[j] !== 2) continue;
          const dd = Math.hypot(o4[0] - spots[j][0], o4[1] - spots[j][1]);
          nearest = Math.min(nearest, dd);
          if (dd < SPOT) {
            if (j === 0) throughStar++;
            else throughFan++;
          }
        }
      }
    }
    for (let i = 0; i < E.n; i++) {
      if (M.barExit(B, E, k, i, time + 0.01, o4) !== 2) exitLong++;
      else if (Math.hypot(o4[0] - spots[i][0], o4[1] - spots[i][1]) > 1e-9) exitLong++;
    }
  }
  ok(exits >= B.stops.length / 2, `most bars have a door the crowd can come out of (${exits} of ${B.stops.length})`);
  ok(planned === exits, `every such door has a way out for the whole crowd (${planned} of ${exits})`);
  ok(exitHits === 0, `coming out of a bar, nobody walks through a wall${exitHits ? ` (${exitHits})` : ""}`);
  ok(throughStar === 0, `coming out of a bar, nobody passes within ${SPOT} m of the celebrity standing on the stop${throughStar ? ` (${throughStar})` : ""}`);
  ok(throughFan === 0, `coming out of a bar, nobody passes within ${SPOT} m of a fan already in place (nearest ${nearest.toFixed(2)} m)`);
  ok(exitLong === 0, `coming out of a bar, each one ends in its ring place by the exit time${exitLong ? ` (${exitLong} off)` : ""}`);

  const o = [0, 0, 0, 0, 0, 0],
    p = [0, 0, 0, 0];
  let events = 0,
    off = 0,
    hits = 0;
  for (let day = 1; day <= 14; day++)
    for (const h of M.dayPlan(day, places)) {
      if (h.kind !== "polttarit") continue;
      events++;
      for (let t = h.start; t < h.end; t += 0.5) {
        M.livePos(places, h, t, p);
        M.polttaritAt(places, h, t, 0, o);
        if (Math.hypot(p[0] - o[0], p[1] - o[1]) > 1e-9) off++;
        for (let i = 0; i < M.STAG.n; i++) {
          M.polttaritAt(places, h, t, i, o);
          if (walls.blocked(o[0], o[1], BODY) >= 0) hits++;
        }
      }
    }
  ok(events > 0 && off === 0, `the group's live position is the groom's (${events} evenings)`);
  ok(hits === 0, `no member inside a building on any evening of two weeks${hits ? ` (${hits})` : ""}`);

  let seen = 0,
    starOff = 0,
    fanHits = 0;
  for (let day = 1; day <= 60; day++)
    for (const h of M.dayPlan(day, places)) {
      if (h.kind !== "celeb") continue;
      seen++;
      for (let t = h.start; t < h.end; t += 0.25) {
        M.livePos(places, h, t, p);
        M.entourageAt(places, h, t, 0, o);
        if (Math.hypot(p[0] - o[0], p[1] - o[1]) > 1e-9) starOff++;
        for (let i = 0; i < M.ENTOURAGE.n; i++) {
          M.entourageAt(places, h, t, i, o);
          if (walls.blocked(o[0], o[1], BODY) >= 0) fanHits++;
        }
      }
    }
  ok(seen > 0 && starOff === 0, `a sighting's live position is the celebrity's (${seen} sightings)`);
  ok(fanHits === 0, `nobody of the entourage inside a building on any sighting of two months${fanHits ? ` (${fanHits})` : ""}`);

  let herds = 0,
    herdOff = 0,
    herdWalled = 0,
    herdSecret = 0;
  for (let day = 1; day <= 60; day++)
    for (const h of M.dayPlan(day, places)) {
      if (h.kind !== "herd") continue;
      herds++;
      if (!h.surprise || h.announce >= 0) herdSecret++;
      for (let t = h.start; t < h.end + 60; t += 0.5) {
        M.livePos(places, h, t, p);
        M.herdAt(places, h, t, 0, o);
        if (Math.hypot(p[0] - o[0], p[1] - o[1]) > 1e-9) herdOff++;
        for (let i = 0; i < 6; i++) {
          M.herdAt(places, h, t, i, o);
          if (walls.blocked(o[0], o[1], 0.5) >= 0) herdWalled++;
          M.herdAt(places, h, t, i, o, 1);
          if (walls.blocked(o[0], o[1], 0.5) >= 0) herdWalled++;
        }
      }
    }
  ok(herds > 0 && herdSecret === 0, `the reindeer herd turns up on some days and stays unannounced (${herds} in two months)`);
  ok(herdOff === 0, "the herd's live position is its leader's");
  ok(herdWalled === 0, `no reindeer of the herd inside a building${herdWalled ? ` (${herdWalled})` : ""}`);

  let teams = 0,
    teamOff = 0,
    teamWalled = 0,
    teamSecret = 0,
    teamStart = 0;
  for (let day = 1; day <= 60; day++)
    for (const h of M.dayPlan(day, places)) {
      if (h.kind !== "husky") continue;
      teams++;
      if (!h.surprise || h.announce >= 0) teamSecret++;
      M.dogAt(places.bus.path, places.bus.stop, 0, h.end - h.start, 0, o);
      if (Math.hypot(o[0] - h.x, o[1] - h.z) > 1) teamStart++;
      for (let t = h.start; t < h.end; t += 0.5) {
        M.livePos(places, h, t, p);
        M.dogAt(places.bus.path, places.bus.stop, M.realSecs(t - h.start), M.realSecs(h.end - h.start), 0, o);
        if (Math.hypot(p[0] - o[0], p[1] - o[1]) > 1e-9) teamOff++;
        for (let i = 0; i < M.TEAM_SIZE; i++) {
          M.dogAt(places.bus.path, places.bus.stop, M.realSecs(t - h.start), M.realSecs(h.end - h.start), i, o);
          if (walls.blocked(o[0], o[1], 0.4) >= 0) teamWalled++;
        }
      }
    }
  ok(teams > 0 && teamSecret === 0, `the runaway husky team turns up on some days and stays unannounced (${teams} in two months)`);
  ok(teamStart === 0, "the team starts out at the bus stop, where the phone alert points");
  ok(teamOff === 0, "the team's live position is its leader's");
  ok(teamWalled === 0, `no husky of the runaway team inside a building${teamWalled ? ` (${teamWalled})` : ""}`);

  let lug = 0,
    lugOff = 0,
    flights = 0,
    flightOff = 0,
    errandSecret = 0;
  for (let day = 1; day <= 60; day++)
    for (const h of M.dayPlan(day, places)) {
      if (h.kind !== "luggage" && h.kind !== "flight") continue;
      if (!h.surprise || h.announce >= 0) errandSecret++;
      if (h.kind === "luggage") {
        lug++;
        if (Math.hypot(h.x - places.airport[0], h.z - places.airport[1]) > 1e-9) lugOff++;
      } else {
        flights++;
        if (Math.hypot(h.x - places.bus.path.at(places.bus.stop)[0], h.z - places.bus.path.at(places.bus.stop)[1]) > 1e-9) flightOff++;
      }
    }
  ok(
    lug > 0 && flights > 0 && errandSecret === 0,
    `the airport errands turn up on some days and stay unannounced (${lug} bag calls, ${flights} flights in two months)`,
  );
  ok(lugOff === 0, "the bag call points at the airport door");
  ok(flightOff === 0, "the tourist waits at the bus stop");

  let lostN = 0,
    strandedN = 0,
    errandBad = 0,
    lostOnFlightDay = 0;
  for (let day = 1; day <= 60; day++) {
    const plan = M.dayPlan(day, places);
    for (const h of plan) {
      if (h.kind !== "lost" && h.kind !== "stranded") continue;
      if (!h.surprise || h.announce >= 0) errandBad++;
      if (h.kind === "lost") {
        lostN++;
        if (plan.some((q) => q.kind === "flight")) lostOnFlightDay++;
      } else {
        strandedN++;
        if (plan.some((q) => q.kind === "lost")) lostOnFlightDay++;
        if (Math.hypot(h.x - places.bus.path.at(places.bus.stop)[0], h.z - places.bus.path.at(places.bus.stop)[1]) > 60) errandBad++;
      }
    }
  }
  ok(
    lostN > 0 && strandedN > 0 && errandBad === 0,
    `the lost tourist and the stranded guide turn up on some days, unannounced and near the bus stop (${lostN}, ${strandedN})`,
  );
  ok(lostOnFlightDay === 0, "the lost tourist never shares a day with the flight tourist or the stranded guide");

  let weddings = 0,
    weddingClash = 0,
    weddingBad = 0;
  for (let day = 1; day <= 120; day++) {
    const plan = M.dayPlan(day, places);
    for (const h of plan) {
      if (h.kind !== "wedding") continue;
      weddings++;
      if (plan.some((q) => q.kind === "lost" || q.kind === "stranded" || q.kind === "flight")) weddingClash++;
      if (!h.surprise || h.announce >= 0 || !places.hotels.some((p) => p[0] === h.x && p[1] === h.z)) weddingBad++;
    }
  }
  ok(weddings > 0 && weddingBad === 0, `the wedding turns up on some days, unannounced and at a hotel (${weddings} in 120 days)`);
  ok(weddingClash === 0, "the wedding never shares a day with the other errands that use the beacon");

  let cuts = 0,
    cutBad = 0,
    wallets = 0,
    walletBad = 0,
    trees = 0,
    treeBad = 0,
    secret = 0;
  for (let day = 1; day <= 60; day++)
    for (const h of M.dayPlan(day, places)) {
      if (h.kind === "blackout") {
        cuts++;
        const hr = (h.start - (day - 1) * 1440) / 60;
        if (hr < 17 || hr >= 22 || h.end - h.start < 90 || h.end - h.start > 150 || day < 2) cutBad++;
        if (!h.surprise || h.announce >= 0) secret++;
        if (M.blackoutLevel(h, h.start - 1) !== 0 || M.blackoutLevel(h, h.end) !== 0) cutBad++;
        if (M.blackoutLevel(h, (h.start + h.end) / 2) !== 1) cutBad++;
        if (M.blackoutLevel(h, h.start + 0.1) !== 0 || M.blackoutLevel(h, h.end - 0.1) !== 0) cutBad++;
      }
      if (h.kind === "wallet") {
        wallets++;
        if (!h.surprise || h.announce >= 0) secret++;
        if (walls.blocked(h.x, h.z, 0.3) >= 0) walletBad++;
      }
      if (h.kind === "tree") {
        trees++;
        if (!h.surprise || h.announce >= 0) secret++;
        const storm = M.dayPlan(day, places).find((e) => e.kind === "storm");
        if (day < 2 || walls.blocked(h.x, h.z, 0.3) >= 0 || (storm && h.start < storm.end) || h.end - h.start < 120) treeBad++;
      }
    }
  ok(cuts > 0 && cutBad === 0, `power cuts turn up in the evening, flicker on and off and are fully dark between (${cuts} in two months, ${cutBad} bad)`);
  ok(wallets > 0 && walletBad === 0, `lost wallets turn up on open street, not inside a building (${wallets} in two months, ${walletBad} bad)`);
  ok(trees > 0 && treeBad === 0, `a fallen tree lies on open road after a storm has passed (${trees} in two months, ${treeBad} bad)`);
  ok(secret === 0, "power cuts, lost wallets and fallen trees stay unannounced");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
