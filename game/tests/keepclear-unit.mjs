import { installBrowserStubs } from "./helpers/browser.mjs";
import { edgePoints, porchPoints, roadCover } from "./helpers/roadCover.mjs";
import { WORLD_DIR, bundleWorld, buildWorld } from "./helpers/world.mjs";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

installBrowserStubs({ noisyPixels: true });

const M = await bundleWorld(`
export { PAVING_CELL_M, pavingCells, squareOutline } from "./src/world/paving.ts";
export { PisteExtras, onRunLine } from "./src/world/pistes.ts";
export { poleFlags } from "./src/render/flagSim.ts";
export { Matrix4 } from "three";
export { YARD_CHUNK, YARD_RANGE_LOW, YARD_SHOW_LOW } from "./src/world/props.ts";
export { Chunked } from "./src/world/mesh.ts";
export { default as seasonFeature } from "./src/season/season.feature.ts";
export { decodeGrayPng } from "./src/world/grayPng.ts";
export { setOpenYardForest, openYardStats } from "./src/world/openYards/dress.ts";
export { findPitch } from "./src/minigames/molkkyPitch.ts";
export { pitchGround } from "./src/minigames/molkkyGround.ts";
export { towKind } from "./src/world/liftShapes.ts";
export { ForestDressing } from "./src/world/forestDressing.ts";
export { xcNet } from "./src/sim/xcTrack.ts";
export { lakeAt } from "./src/sim/iceField.ts";
export { addRoomDoor, inTheWay } from "./src/world/wayFree.ts";
export { interactionSpots, liftEntrySpot } from "./src/world/spots.ts";
`);
const { KeepClear } = M;

const TAKEABLES = 1135;
const TAKEABLE_FP = "27147dc1";
const KNOCKABLES = 3745;
const KNOCKABLE_FP = "e1f90d76";
/** Saves and the room's parked-car memory name these ids, so a change that renumbers them must update these. */
const YARD_TAKEABLES = 2774;
const YARD_TAKEABLE_FP = "c81bb437";
const YARD_KNOCKABLES = 1219;
const YARD_KNOCKABLE_FP = "4b631616";
const FELL_TAKEABLES = 265;
const FELL_TAKEABLE_FP = "6ae0ed3b";
const FELL_KNOCKABLES = 30;
const FELL_KNOCKABLE_FP = "fd5c1166";
const fnv = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
};

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const k = new KeepClear();
  k.door({ x: 0, z: 0, nx: 1, nz: 0, venue: { name: "Bar" } });
  ok(k.hit(1, 0, 0.1), "right in front of a venue door is kept clear");
  ok(k.hit(5.5, 1.5, 0.1), "the way out of a venue door is kept clear 5.5 m out");
  ok(!k.hit(5.5, 3, 0.4), "beside the way out is free");
  ok(!k.hit(-4, 0, 0.5), "behind the wall, past the door circle, is free");
  ok(k.hit(-0.5, 2.8, 0.1), "along the wall within 3 m of the door is kept clear");
  ok(k.hitBox(4, 3.2, 0, 1.0, 2.4), "a car whose body crosses the way out hits");
  ok(!k.hitBox(4, 5.6, 0, 1.0, 2.4), "a car beside the way out does not");
  const d = new KeepClear();
  d.door({ x: 0, z: 0, nx: 0, nz: 1 });
  ok(d.hit(0, 2.5, 0.1) && !d.hit(0, 4.5, 0.1) && !d.hit(2.6, 0, 0.1), "an ordinary door keeps a smaller patch");
  const c = new KeepClear();
  c.counter(10, 10, 0, 1.5, 2.2);
  ok(c.hit(10, 14, 0.5) && c.hit(11.8, 12, 0.1), "the queue in front of a counter is kept clear");
  ok(!c.hit(10, 18.5, 0.5) && !c.hit(13.5, 13, 0.4), "past the queue and beside it is free");
  ok(c.count === 1 && d.count === 2 && k.count === 2, "a door is two zones, a counter one");
}

// centre (props.ts update()). Anything within YARD_RANGE_LOW of the camera must be in a shown chunk, wherever the
{
  const set = new M.Chunked(M.YARD_CHUNK, 4000);
  let worst = 0;
  for (let i = 0; i <= 20; i++)
    for (let j = 0; j <= 20; j++) {
      const cx = 1000 + (i / 20) * M.YARD_CHUNK,
        cz = -500 + (j / 20) * M.YARD_CHUNK;
      for (let a = 0; a < 64; a++)
        for (const d of [0, 0.5 * M.YARD_RANGE_LOW, M.YARD_RANGE_LOW - 0.01]) {
          const x = cx + Math.cos((a / 64) * Math.PI * 2) * d,
            z = cz + Math.sin((a / 64) * Math.PI * 2) * d;
          const [kx, kz] = set.centre(set.key(x, z));
          worst = Math.max(worst, Math.hypot(kx - cx, kz - cz));
        }
    }
  ok(
    worst < M.YARD_SHOW_LOW,
    `low graphics: everything within ${M.YARD_RANGE_LOW} m of the camera is in a shown yard chunk (farthest centre ${worst.toFixed(1)} m, shown to ${M.YARD_SHOW_LOW.toFixed(1)} m)`,
  );
}

const W = WORLD_DIR;
const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
const forestPng = readFileSync(W + meta.forestMask);
const forest = await M.decodeGrayPng(new Uint8Array(forestPng));
{
  const idat = [];
  for (let o = 8; o + 8 <= forestPng.length; o += 12 + forestPng.readUInt32BE(o))
    if (forestPng.toString("latin1", o + 4, o + 8) === "IDAT") idat.push(forestPng.subarray(o + 8, o + 8 + forestPng.readUInt32BE(o)));
  const raw = inflateSync(Buffer.concat(idat));
  const { width: w, height: h } = forest;
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const f = raw[y * (w + 1)],
        v = raw[y * (w + 1) + 1 + x];
      const a = x ? px[y * w + x - 1] : 0,
        b = y ? px[(y - 1) * w + x] : 0,
        c = x && y ? px[(y - 1) * w + x - 1] : 0;
      const p = a + b - c,
        pa = Math.abs(p - a),
        pb = Math.abs(p - b),
        pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      px[y * w + x] = (v + pred) & 255;
    }
  let same = forest.px.length === px.length;
  for (let i = 0; same && i < px.length; i++) same = forest.px[i] === px[i];
  ok(same && w === 1024 && h === 1024, `the forest mask decodes to the file's own pixels (${w} x ${h})`);
}

const lanternsAt = (q) => q.obstacles.filter((o) => o.circle && o.hw === 0.12);

{
  const { hf, f, q, town, props, roads, pistes, keepClear, doorZones, huts, season, world } = buildWorld(M);

  {
    const net = M.xcNet(f);
    const signs = [];
    M.setSolidSink((x, z) => signs.push([x, z]));
    const dressing = new M.ForestDressing(hf, q, { youngSpruce: () => ({}), densityAt: () => 0.6, eachTrunk() {} }, f);
    M.setSolidSink((x, z, r) => q.addCircle(x, z, r));
    const onTrack = signs.filter(([x, z]) => net.at(x, z, {}, 0)).length;
    ok(signs.length > 500 && onTrack === 0, `no trail sign stands on a ski track (${onTrack} of ${signs.length})`);
    const onRoad = signs.filter(([x, z]) => q.isOnRoad(x, z)).length;
    ok(onRoad === 0, `no trail sign stands on a road (${onRoad})`);
    let bushes = 0;
    for (const t of net.trails) for (let i = 0; i < t.xs.length; i += 5) if (dressing.ok(t.xs[i], t.zs[i], 0.2)) bushes++;
    ok(bushes === 0, `no bush or sapling grows on a ski track (${bushes} open spots)`);
    let ashore = 0;
    const onIce = [];
    for (const lake of f.lakes) {
      const xs = lake.outline.map((p) => p[0]),
        zs = lake.outline.map((p) => p[1]);
      for (let cx = Math.floor(Math.min(...xs) / 16); cx * 16 < Math.max(...xs); cx++)
        for (let cz = Math.floor(Math.min(...zs) / 16); cz * 16 < Math.max(...zs); cz++)
          dressing.buildNear(cx, cz).forEach((placed) => {
            for (let i = 0; i < placed.length; i += 16) {
              const [x, z, ex, ez] = [placed[i + 12], placed[i + 14], placed[i] / 2, placed[i + 2] / 2];
              // only a log is longer than it is thick, along its x axis; the last few centimetres depend on the slope it lies on
              const spots = Math.hypot(ex, ez) > placed[i + 5] ? [-0.9, 0, 0.9].map((k) => [x + ex * k, z + ez * k]) : [[x, z]];
              if (spots.some((p) => M.lakeAt(f, ...p))) onIce.push([x, z]);
              else ashore++;
            }
          });
    }
    ok(ashore > 100 && onIce.length === 0, `no bush, stone or log lies on a lake (${onIce.length}, and ${ashore} ashore)`);
  }

  ok(M.seasonFeature.after.includes("skiHire"), "the season's decorations are placed after the rental huts");
  ok(town.doors.some((d) => d.venue) && doorZones >= 2 * town.doors.length, `every door keeps its ground clear (${town.doors.length} doors)`);

  const doors = new KeepClear();
  doors.doors(town.doors, f.venues);
  const cars = props.takeables().filter((t) => t.kind === "car" || t.kind === "van" || t.kind === "pickup" || t.kind === "mound");
  const atDoor = cars.filter((t) => doors.hitBox(t.x, t.z, t.yaw, 1.0, 2.45));
  ok(cars.length > 500, `parked cars are placed (${cars.length})`);
  ok(atDoor.length === 0, `no parked car in front of a door${atDoor.length ? `: ids ${atDoor.map((t) => t.id).join(", ")}` : ""}`);
  const onTrack = props.takeables().filter((t) => t.kind !== "skis" && t.kind !== "board" && t.kind !== "snowmobile" && q.onXc(t.x, t.z, 0));
  ok(onTrack.length === 0, `no car, sled or other takeable on a cross-country track${onTrack.length ? `: ids ${onTrack.map((t) => t.id).join(", ")}` : ""}`);
  // placement on main before cars were moved off doors; moving a car must leave every id, kind and colour as it was.
  const tk = props.takeables();
  const kn = props.knockables();
  const takeFp = fnv(
    tk
      .slice(0, TAKEABLES)
      .map((t) => `${t.id}:${t.kind}:${t.color}:${t.rack}`)
      .join("|"),
  );
  const knockFp = fnv(
    kn
      .slice(0, KNOCKABLES)
      .map((k) => `${k.id}:${k.kind}`)
      .join("|"),
  );
  ok(
    tk.every((t, i) => t && t.id === i),
    `takeable ids run 0..${tk.length - 1} with no gap`,
  );
  ok(tk.length > TAKEABLES && takeFp === TAKEABLE_FP, `takeable ids, kinds and colours as before (${tk.length} ${takeFp}, want ${TAKEABLES} ${TAKEABLE_FP})`);
  ok(kn.length > KNOCKABLES && knockFp === KNOCKABLE_FP, `knockable ids and kinds as before (${kn.length} ${knockFp}, want ${KNOCKABLES} ${KNOCKABLE_FP})`);
  const yardTakeFp = fnv(
    tk
      .slice(TAKEABLES, TAKEABLES + YARD_TAKEABLES)
      .map((t) => `${t.id}:${t.kind}:${t.color}:${t.rack}`)
      .join("|"),
  );
  const yardKnockFp = fnv(
    kn
      .slice(KNOCKABLES, KNOCKABLES + YARD_KNOCKABLES)
      .map((k) => `${k.id}:${k.kind}`)
      .join("|"),
  );
  ok(
    yardTakeFp === YARD_TAKEABLE_FP,
    `the open-area dressing's takeable ids, kinds and colours as before (${YARD_TAKEABLES} ${yardTakeFp}, want ${YARD_TAKEABLES} ${YARD_TAKEABLE_FP})`,
  );
  ok(
    yardKnockFp === YARD_KNOCKABLE_FP,
    `the open-area dressing's knockable ids and kinds as before (${YARD_KNOCKABLES} ${yardKnockFp}, want ${YARD_KNOCKABLES} ${YARD_KNOCKABLE_FP})`,
  );
  const fellTake = tk.slice(TAKEABLES + YARD_TAKEABLES);
  const fellKnock = kn.slice(KNOCKABLES + YARD_KNOCKABLES);
  const fellTakeFp = fnv(fellTake.map((t) => `${t.id}:${t.kind}:${t.color}:${t.rack}`).join("|"));
  const fellKnockFp = fnv(fellKnock.map((k) => `${k.id}:${k.kind}`).join("|"));
  ok(
    fellTake.length === FELL_TAKEABLES && fellTakeFp === FELL_TAKEABLE_FP && fellTake.every((t) => t.kind === "skis" || t.kind === "board"),
    `upper-fell ski racks append takeable skis (${fellTake.length} ${fellTakeFp}, want ${FELL_TAKEABLES} ${FELL_TAKEABLE_FP})`,
  );
  ok(
    fellKnock.length === FELL_KNOCKABLES && fellKnockFp === FELL_KNOCKABLE_FP,
    `upper-fell ski racks append knockables (${fellKnock.length} ${fellKnockFp}, want ${FELL_KNOCKABLES} ${FELL_KNOCKABLE_FP})`,
  );
  ok(
    props.counts.fellLiftSkiRacks === 23 && (props.counts.fellVenueSkiRacks ?? 0) >= 7,
    `upper-fell racks cover lift tops and remote venues (${props.counts.fellLiftSkiRacks ?? 0} lift, ${props.counts.fellVenueSkiRacks ?? 0} venue)`,
  );
  const driven = new Set(["main", "street", "service"]);
  const inRoad = (x, z, deep = 0) => (q.nearestRoad(x, z, -1, driven)?.edge ?? 1) < -deep;
  const pairs = (l) => Array.from({ length: l.length / 2 }, (_, i) => [l[i * 2], l[i * 2 + 1]]);
  const say = (l) => (l.length ? `: ${l.map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`).join(" ")}` : "");
  const badLamps = pairs(town.lamps).filter(([x, z]) => inRoad(x, z) || q.nearBuilding(x, z, 1));
  ok(town.lamps.length > 4000 && badLamps.length === 0, `no street lamp stands in a road or a wall${say(badLamps)}`);
  ok(
    pairs(town.dealtLamps).some(([x, z]) => inRoad(x, z)) && town.dealtLamps.length === town.lamps.length,
    "lamps dealt a place in a road were moved, none was dropped",
  );
  const shifted = pairs(town.lamps).filter(([x, z], i) => x !== town.dealtLamps[i * 2] || z !== town.dealtLamps[i * 2 + 1]);
  const lampsAtDoor = shifted.filter(([x, z]) => doors.hit(x, z, 0.3));
  ok(lampsAtDoor.length === 0, `no moved lamp stands in front of a door${say(lampsAtDoor)}`);
  const crowded = shifted.filter(([x, z]) => pairs(town.lamps).filter(([a, b]) => Math.hypot(a - x, b - z) < 4).length > 1);
  ok(crowded.length === 0, `no moved lamp stands beside another (${shifted.length} moved)${say(crowded)}`);
  {
    const inHouse = (x, z, r) => q.nearBuilding(x, z, r);
    const onWay = (x, z) => q.isOnRoad(x, z) || q.isOnPath(x, z);
    const placedIn = (extras, child, count) => {
      const at = new M.Matrix4();
      return Array.from({ length: count }, (_, i) => {
        extras.group.children[child].getMatrixAt(i, at);
        return [at.elements[12], at.elements[14]];
      });
    };
    const mastsOf = (inside) => {
      const extras = new M.PisteExtras(
        (x, z) => hf.heightAt(x, z),
        f,
        new M.GlowMap(3000, 8),
        [],
        () => false,
        inside,
        onWay,
      );
      return placedIn(extras, 1, extras.floodCount);
    };
    const masts = placedIn(pistes, 1, pistes.floodCount);
    const doubled = masts.filter(([x, z], i) => masts.slice(i + 1).some(([a, b]) => Math.hypot(a - x, b - z) < 2.5));
    ok(doubled.length === 0, `no two floodlight masts stand in each other${say(doubled)}`);
    const poles = placedIn(pistes, 0, pistes.markerCount);
    const indoors = poles.filter(([x, z]) => inHouse(x, z, 0));
    ok(poles.length > 1000 && indoors.length === 0, `no slope pole stands in a house (${poles.length})${say(indoors)}`);
    const banners = pairs(props.slowBanners);
    const atBanner = poles.filter(([x, z]) => banners.some(([a, b]) => Math.hypot(a - x, b - z) < 2));
    ok(banners.length > 10 && atBanner.length === 0, `or beside a slow-zone banner (${banners.length})${say(atBanner)}`);
    const bad = masts.filter(([x, z]) => inHouse(x, z, 1.4));
    const unmoved = mastsOf(() => false);
    const dealt = unmoved.filter(([x, z]) => inHouse(x, z, 0));
    ok(bad.length === 0 && dealt.length > 0 && masts.length > 100, `no floodlight mast stands in a house (${masts.length}; ${dealt.length} would)${say(bad)}`);
    const moved = masts.filter(([x, z]) => !unmoved.some(([a, b]) => a === x && b === z));
    const inTheRun = moved.filter(([x, z]) => onWay(x, z) || M.onRunLine(f.pistes, x, z, 12));
    ok(
      moved.length > 0 && masts.length <= unmoved.length && inTheRun.length === 0,
      `only masts dealt a place in a house move, and none into a run or a way (${moved.length} moved)${say(inTheRun)}`,
    );
  }
  const under = pairs(town.balconies).filter(([x, z]) => lanternsAt(q).some((o) => Math.hypot(o.x - x, o.z - z) < 1.5));
  ok(town.balconies.length > 1000 && under.length === 0, `no lantern stands up through a balcony${say(under)}`);
  // the wall a balcony hangs on fills 10 or 11 of 32 directions at this distance from its middle; more is a second wall
  const wallsRound = (x, z) =>
    Array.from({ length: 32 }, (_, k) => (k * Math.PI) / 16).filter((t) => q.nearBuilding(x + Math.cos(t) * 1.2, z + Math.sin(t) * 1.2, 0)).length;
  const walled = pairs(town.balconies).filter(([x, z]) => wallsRound(x, z) > 12);
  ok(walled.length === 0, `no balcony goes into another wall${say(walled)}`);
  const porches = town.doors.filter((d) => d.porch);
  const pressed = porches.filter(({ x, z, nx, nz, porch: { half, out } }) =>
    [-half, 0, half].some((s) => [0.5, 1].some((k) => q.nearBuilding(x - nz * s + nx * (out * k - 0.4), z + nx * s + nz * (out * k - 0.4), 0))),
  );
  ok(porches.length > 600 && pressed.length === 0, `no porch reaches into another wall (${porches.length})${say(pressed.map((d) => [d.x, d.z]))}`);
  const drawn = roadCover(roads.group);
  const inDrawnRoad = (points) => points.some(([x, z]) => drawn.depth(x, z) > 0.3);
  const housesInRoad = f.buildings.filter((b) => inDrawnRoad(edgePoints(b.points)));
  ok(drawn.triangles > 10000 && housesInRoad.length === 0, `no house stands more than 0.3 m in a road${say(housesInRoad.map((b) => b.points[0]))}`);
  const porchesInRoad = porches.filter((d) => inDrawnRoad(porchPoints(d)));
  const onRoadDeck = 0.065;
  const slabs = M.pavingCells(M.squareOutline(f.roads));
  const paved = (x, z) => slabs.some(([sx, sz]) => x > sx - 0.3 && x < sx + M.PAVING_CELL_M + 0.3 && z > sz - 0.3 && z < sz + M.PAVING_CELL_M + 0.3);
  const raised = porches.filter(({ x, z, nx, nz, porch }) => {
    const [px, pz] = [x + nx * (porch.out - 0.8), z + nz * (porch.out - 0.8)];
    return roads.deck.at(px, pz) > onRoadDeck && !paved(px, pz);
  });
  ok(raised.length <= 1, `the ground under a porch is not raised to a road, but for one at a road's round end${say(raised.map((d) => [d.x, d.z]))}`);
  ok(porchesInRoad.length === 0, `no porch stands more than 0.3 m in a road${say(porchesInRoad.map((d) => [d.x, d.z]))}`);
  const facing = town.doors.filter((d) => !d.venue && [0.1, 0.6].every((o) => q.nearBuilding(d.x + d.nx * o, d.z + d.nz * o, 0)));
  ok(facing.length === 0, `no door opens onto another house's wall${say(facing.map((d) => [d.x, d.z]))}`);
  const thin = roads.group.children
    .filter((mesh) => mesh.name === "roads")
    .flatMap((mesh) => {
      const { array: at } = mesh.geometry.getAttribute("position"),
        { array: road } = mesh.geometry.getAttribute("aR");
      return Array.from({ length: at.length / 3 }, (_, i) => i)
        .filter((i) => road[i * 4 + 2] < 2.95 && road[i * 4 + 3] < 0.45)
        .map((i) => [at[i * 3], at[i * 3 + 2]]);
    });
  ok(thin.length === 0, `no road is drawn as a strip under 0.9 m wide${say(thin)}`);
  const half = { car: [1, 2.5], van: [1, 2.5], pickup: [1, 2.5], mound: [1, 2.5], snowmobile: [0.55, 1.5] };
  const vehicles = tk.filter((t) => half[t.kind]);
  const inVehicle = (x, z) =>
    vehicles.some((t) => {
      const dx = x - t.x,
        dz = z - t.z,
        c = Math.cos(t.yaw),
        s = Math.sin(t.yaw);
      return Math.abs(dx * c - dz * s) < half[t.kind][0] && Math.abs(dx * s + dz * c) < half[t.kind][1];
    });
  const along = (k, reach) => [-reach, 0, reach].map((o) => [k.x + Math.cos(k.yaw) * o, k.z - Math.sin(k.yaw) * o]);
  const standing = (kind) => kn.filter((k) => k.kind === kind && Math.abs(k.x) < 9000);
  const parkedInto = [...standing("heater").map((k) => [k.x, k.z]), ...standing("fence").flatMap((k) => along(k, 1.2))].filter(([x, z]) => inVehicle(x, z));
  ok(standing("fence").length > 300 && parkedInto.length === 0, `no fence or heater post stands in a parked car or snowmobile${say(parkedInto)}`);
  const racksInWall = standing("rack").filter((k) => along(k, 1.6).some(([x, z]) => q.nearBuilding(x, z, 0)));
  ok(standing("rack").length > 30 && racksInWall.length === 0, `no ski rack reaches into a wall${say(racksInWall.map((k) => [k.x, k.z]))}`);
  const inBox = (x, z) =>
    q.obstacles.some((o) => {
      const dx = x - o.x,
        dz = z - o.z;
      return !o.circle && Math.abs(dx * o.c - dz * o.s) < o.hw && Math.abs(dx * o.s + dz * o.c) < o.hd;
    });
  const onRacks = tk.filter((t) => (t.kind === "skis" || t.kind === "board") && t.rack >= 0 && Math.abs(t.x) < 9000);
  const loose = onRacks.filter((t) => !inBox(t.x, t.z)).map((t) => [t.x, t.z]);
  ok(onRacks.length > 300 && loose.length === 0, `a ski rack is solid from end to end (${onRacks.length} skis and boards)${say(loose)}`);
  const racksCut = standing("rack").filter((k) => !along(k, 1.55).every(([x, z]) => inBox(x, z)));
  ok(racksCut.length === 0, `and so is every rack that can be knocked down${say(racksCut.map((k) => [k.x, k.z]))}`);
  const waved = M.poleFlags.filter((d) => d.kind === "pennant" && q.nearBuilding(d.x, d.z, d.L));
  ok(M.poleFlags.length > 0 && waved.length === 0, `no pennant waves through a wall${say(waved.map((d) => [d.x, d.z]))}`);
  const lanterns = lanternsAt(q);
  const badLanterns = lanterns.filter((o) => inRoad(o.x, o.z)).map((o) => [o.x, o.z]);
  ok(lanterns.length >= 10 && badLanterns.length === 0, `no lantern or thin post stands in a road (${lanterns.length})${say(badLanterns)}`);
  const villageCars = cars.filter((t) => t.id < TAKEABLES);
  const onLane = villageCars.filter((t) => inRoad(t.x, t.z)).map((t) => [t.x, t.z]);
  ok(onLane.length === 0, `no parked car stands on a lane${say(onLane)}`);
  const boxes = q.obstacles.filter((o) => !o.circle && o.hw > 0.7 && o.hd > 1.5 && o.hd < 3.5);
  const noBox = villageCars.filter((t) => !boxes.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < (t.kind === "mound" ? 0.6 : 0.01)));
  ok(noBox.length === 0, `every parked car is solid where it stands (${noBox.length} not)`);

  ok((props.counts.carsMovedFromDoors ?? 0) > 0, `cars dealt a bay at a door were moved (${props.counts.carsMovedFromDoors ?? 0})`);

  ok(huts.length >= 4, `rental huts placed (${huts.length})`);
  ok(
    huts.some((h) => h.name.endsWith("Glacier Express top")),
    "a rental hut stands at the Glacier Express top where the helicopter lands",
  );
  const own = new KeepClear();
  own.doors(town.doors, f.venues);
  for (const h of huts) own.counter(h.x, h.z, h.yaw, 1.5, 2.2);
  const inZone = (list, r, k = keepClear) => list.filter(([x, z]) => k.hit(x, z, r));
  ok(season.trees.length >= 8, `Christmas trees placed (${season.trees.length})`);
  ok(inZone(season.trees, 1.5).length === 0, "no Christmas tree in front of a door or a counter");
  ok(inZone(season.trees, 1.5, own).length === 0, "no Christmas tree at a rental hut's counter");
  const underTree = season.chairs.filter(([x, z]) => season.trees.some((t) => Math.hypot(t[0] - x, t[1] - z) < 1.9));
  ok(season.chairs.length > 5 && underTree.length === 0, `no deckchair stands in a Christmas tree (${season.chairs.length})${say(underTree)}`);
  ok(inZone(season.chairs, 0.6).length === 0, "no deckchair in front of a door or a counter");
  ok(inZone(season.stalls, 1.7, own).length === 0, "no market stall in front of a door or a rental hut");
  ok(!own.hit(season.stand[0], season.stand[1], 1.4), "the fireworks stand is not in front of a door or a rental hut");
  ok(
    huts.every((h) => !doors.hit(h.x, h.z, 3)),
    "no rental hut in front of a door",
  );

  const pitch = M.findPitch(M.pitchGround(world, false), props.square[0], props.square[1]);
  const queue = (l) => {
    const big = l.type === "gondola" || l.type === "chair_lift";
    return (l.type === "gondola" ? 11 : big ? 7 : 2) + 1.5 + (big ? 12 : 7);
  };
  const bad = {};
  const add = (k, x, z) => {
    const l = (bad[k] ??= []);
    if (l.length < 3) l.push(`${x.toFixed(1)}, ${z.toFixed(1)}`);
    else l.push("");
  };
  const it = M.openYardStats.items;
  for (let i = 0; i < it.length; i += 3) {
    const x = it[i],
      z = it[i + 1];
    if (world.placement.nearBuilding(x, z, 0)) add("in a building", x, z);
    if (world.isOnRoad(x, z)) add("on a road or path", x, z);
    if (world.pisteAt(x, z)) add("on a piste", x, z);
    if (world.keepClear.hit(x, z, 0) || own.hit(x, z, 0)) add("in a door way or counter queue", x, z);
    for (const s of f.busStops ?? []) if (Math.hypot(s.x - x, s.z - z) < 4) add("at a bus stop", x, z);
    for (const l of f.lifts) if (l.points.length >= 2 && Math.hypot(l.points[0][0] - x, l.points[0][1] - z) < queue(l)) add("in a lift queue", x, z);
    for (const h of huts) if (Math.hypot(h.x - x, h.z - z) < 4.5) add("at a rental hut", x, z);
    if (pitch) {
      const a = (x - pitch.x) * pitch.dx + (z - pitch.z) * pitch.dz,
        c = -(x - pitch.x) * pitch.dz + (z - pitch.z) * pitch.dx;
      if (a > -3.5 && a < 10 && Math.abs(c) < 4.2) add("on the mölkky pitch", x, z);
    }
  }
  ok(it.length / 3 > 3000, `the open areas are dressed (${it.length / 3} props in ${M.openYardStats.dressed} areas)`);
  ok(!!pitch, "the mölkky pitch is placed");

  const inTheWay = [];
  let towed = 0;
  for (const l of f.lifts) {
    const kind = M.towKind(l.type);
    if (!kind && l.type !== "magic_carpet") continue;
    const side = { tbar: 1.6, platter: 1.2 }[kind] ?? 0;
    for (let i = 1; i < l.points.length; i++) {
      const [ax, az] = l.points[i - 1],
        [bx, bz] = l.points[i];
      const len = Math.hypot(bx - ax, bz - az),
        ux = (bx - ax) / len,
        uz = (bz - az) / len;
      towed += len;
      for (let s = 0; s < len; s += 0.5) {
        const at = { x: ax + ux * s - uz * side, y: 0, z: az + uz * s + ux * side };
        const [x, z] = [at.x, at.z];
        if (q.collide(at, 0.3)) inTheWay.push(`${l.name} ${x.toFixed(0)}, ${z.toFixed(0)}`);
      }
    }
  }
  ok(
    towed > 9000 && !inTheWay.length,
    `nothing stands in the way of people on the drag lifts (${(towed / 1000).toFixed(1)} km${inTheWay.length ? `: ${[...new Set(inTheWay)].join("; ")}` : ""})`,
  );
  for (const what of [
    "in a building",
    "on a road or path",
    "on a piste",
    "in a door way or counter queue",
    "at a bus stop",
    "in a lift queue",
    "at a rental hut",
    "on the mölkky pitch",
  ]) {
    const l = bad[what] ?? [];
    ok(l.length === 0, `no open-area prop ${what}${l.length ? ` (${l.length}: ${l.filter((s) => s).join("; ")})` : ""}`);
  }
}

{
  const { f, keepClear } = buildWorld(M);
  const world = { keepClear };
  const spots = f.lifts.filter((l) => l.points.length >= 2).map((l) => M.liftEntrySpot(l));
  const inQueue = (sp) => [sp.x + sp.nx * 2, sp.z + sp.nz * 2];
  ok(
    f.venues.every((v) => M.inTheWay(world, v.door[0], v.door[1], 0.35)),
    `players' snow stays out of all ${f.venues.length} venue doorways`,
  );
  const open = spots.filter((sp) => !M.inTheWay(world, ...inQueue(sp), 0.35));
  for (const sp of spots) M.interactionSpots.add(sp);
  ok(open.length > 0 && spots.every((sp) => M.inTheWay(world, ...inQueue(sp), 0.35)), `and out of all ${spots.length} lift queues`);
  const [x, z] = [f.venues[0].door[0] + 400, f.venues[0].door[1] + 3000];
  ok(!M.inTheWay(world, x, z, 0.35), "open ground is free to build on");
  M.addRoomDoor(x, z);
  ok(M.inTheWay(world, x + 3, z, 0.35) && !M.inTheWay(world, x + 4, z, 0.35), "a meeting room's door is kept free too");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
