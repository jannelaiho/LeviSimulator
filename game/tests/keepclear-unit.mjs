// Node unit checks for the ground kept clear in front of doors and counters (src/world/keepClear.ts): the zone
// getImageData returns noise, as browsers that resist fingerprinting do: placement must not read pixels back from a
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const ROOT = new URL("..", import.meta.url).pathname;

const ctx2d = () =>
  new Proxy(
    {},
    {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData")
          return (_x, _y, w, h) => {
            const data = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 256;
            return { data, width: w, height: h };
          };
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
export { Heightfield, buildTerrain } from "./src/world/terrain.ts";
export { WorldQueries } from "./src/world/queries.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Town } from "./src/world/town.ts";
export { XcTracks, LIFT as XC_LIFT } from "./src/world/xcTracks.ts";
export { Yards } from "./src/world/yards.ts";
export { RoadSurface } from "./src/world/roads.ts";
export { SlopeJumps } from "./src/world/slopeJumps.ts";
export { Props, YARD_CHUNK, YARD_RANGE_LOW, YARD_SHOW_LOW } from "./src/world/props.ts";
export { Chunked } from "./src/world/mesh.ts";
export { setSolidSink, collideDyn } from "./src/world/thinSolids.ts";
export { KeepClear } from "./src/world/keepClear.ts";
export { buildPlaces } from "./src/events/places.ts";
export { placeHuts } from "./src/player/skiHire.ts";
export { seasonSpots } from "./src/season/mount.ts";
export { default as seasonFeature } from "./src/season/season.feature.ts";
export { XC_ENABLED, YARDS_ENABLED, TUIKKU_ENABLED } from "./src/flags.ts";
export { decodeGrayPng } from "./src/world/grayPng.ts";
export { setOpenYardForest, openYardStats } from "./src/world/openYards/dress.ts";
export { findPitch } from "./src/minigames/molkkyPitch.ts";
export { pitchGround } from "./src/minigames/molkkyGround.ts";
export { TuikkuSite } from "./src/world/tuikku.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "yards-on",
      setup(b) {
        b.onLoad({ filter: /src[\\/]flags\.ts$/ }, (a) => ({
          contents: readFileSync(a.path, "utf8").replace(/YARDS_ENABLED: boolean = false/, "YARDS_ENABLED: boolean = true"),
          loader: "ts",
        }));
      },
    },
  ],
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { KeepClear } = M;

const TAKEABLES = 1984;
const TAKEABLE_FP = "bfd8c4e3";
const KNOCKABLES = 3766;
const KNOCKABLE_FP = "f00a450e";
/** The open-area dressing's own, after those: count and the same hash of its ids. Saves and the room's parked-car
 * memory name them too, so a change to the dressing that renumbers them must update these and say so. */
const YARD_TAKEABLES = 2639;
const YARD_TAKEABLE_FP = "1cc92e2e";
const YARD_KNOCKABLES = 1091;
const YARD_KNOCKABLE_FP = "ab8a938f";
const FELL_TAKEABLES = 265;
const FELL_TAKEABLE_FP = "9f3140ba";
const FELL_KNOCKABLES = 30;
const FELL_KNOCKABLE_FP = "614dcc25";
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

const W = ROOT + "public/world/";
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

{
  const f = JSON.parse(readFileSync(W + "features.json", "utf8"));
  const hb = readFileSync(W + meta.heightFile);
  const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
  M.setOpenYardForest(forest, meta.size / 2);
  const terrain = M.buildTerrain(hf, { image: {} }, 2);
  const q = new M.WorldQueries(f, meta.size / 2);
  q.groundAt = (x, z) => hf.heightAt(x, z);
  M.setSolidSink((x, z, r) => q.addCircle(x, z, r));
  const glow = new M.GlowMap(meta.size / 2, 8);
  const lights = [];
  const info = console.info;
  console.info = noop;
  const town = new M.Town(hf, f, q, glow, lights, terrain.uniforms);
  if (M.TUIKKU_ENABLED) M.TuikkuSite.create(hf, f, q, glow, lights, terrain.uniforms, town.group);
  const xc = M.XC_ENABLED ? new M.XcTracks(hf, f, glow, lights, terrain.uniforms, terrain.heightTex, terrain.detailTex) : null;
  if (xc)
    for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
      l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
  const keepClear = new KeepClear();
  keepClear.doors(town.doors, f.venues);
  const doorZones = keepClear.count;
  const props = new M.Props(hf, f, q, town, glow, lights, terrain.uniforms, keepClear);
  new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
  props.finishOpenYards();
  const roads = new M.RoadSurface(hf, f, q, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  if (xc) for (const t of xc.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, M.XC_LIFT);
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
  const huts = M.placeHuts(world);
  const season = M.seasonSpots(world, places);
  console.info = info;

  ok(M.seasonFeature.after.includes("skiHire"), "the season's decorations are placed after the rental huts");
  ok(town.doors.some((d) => d.venue) && doorZones >= 2 * town.doors.length, `every door keeps its ground clear (${town.doors.length} doors)`);

  const doors = new KeepClear();
  doors.doors(town.doors, f.venues);
  const cars = props.takeables().filter((t) => t.kind === "car" || t.kind === "van" || t.kind === "pickup" || t.kind === "mound");
  const atDoor = cars.filter((t) => doors.hitBox(t.x, t.z, t.yaw, 1.0, 2.45));
  ok(cars.length > 500, `parked cars are placed (${cars.length})`);
  ok(atDoor.length === 0, `no parked car in front of a door${atDoor.length ? `: ids ${atDoor.map((t) => t.id).join(", ")}` : ""}`);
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
  const sameCount = (n, want) => (M.YARDS_ENABLED ? n > want : n === want);
  ok(
    tk.every((t, i) => t && t.id === i),
    `takeable ids run 0..${tk.length - 1} with no gap`,
  );
  ok(
    sameCount(tk.length, TAKEABLES) && takeFp === TAKEABLE_FP,
    `takeable ids, kinds and colours as before (${tk.length} ${takeFp}, want ${TAKEABLES} ${TAKEABLE_FP})`,
  );
  ok(
    sameCount(kn.length, KNOCKABLES) && knockFp === KNOCKABLE_FP,
    `knockable ids and kinds as before (${kn.length} ${knockFp}, want ${KNOCKABLES} ${KNOCKABLE_FP})`,
  );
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
  ok((props.counts.carsMovedFromDoors ?? 0) > 0, `cars dealt a bay at a door were moved (${props.counts.carsMovedFromDoors ?? 0})`);

  ok(huts.length >= 4, `rental huts placed (${huts.length})`);
  const own = new KeepClear();
  own.doors(town.doors, f.venues);
  for (const h of huts) own.counter(h.x, h.z, h.yaw, 1.5, 2.2);
  const inZone = (list, r, k = keepClear) => list.filter(([x, z]) => k.hit(x, z, r));
  ok(season.trees.length >= 20, `Christmas trees placed (${season.trees.length})`);
  ok(inZone(season.trees, 1.5).length === 0, "no Christmas tree in front of a door or a counter");
  ok(inZone(season.trees, 1.5, own).length === 0, "no Christmas tree at a rental hut's counter");
  ok(inZone(season.chairs, 0.6).length === 0, "no deckchair in front of a door or a counter");
  ok(inZone(season.stalls, 1.7, own).length === 0, "no market stall in front of a door or a rental hut");
  ok(!own.hit(season.stand[0], season.stand[1], 1.4), "the fireworks stand is not in front of a door or a rental hut");
  ok(
    huts.every((h) => !doors.hit(h.x, h.z, 3)),
    "no rental hut in front of a door",
  );

  if (M.YARDS_ENABLED) {
    // the game's own search for the pitch (Molkky.findSite), which sees the ground the dressing took (takenSpots.ts)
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
        // the pitch (molkkyPitch.ts: 2.5 m behind the line to 9 m out, 3.2 m either side) and a metre round it
        const a = (x - pitch.x) * pitch.dx + (z - pitch.z) * pitch.dz,
          c = -(x - pitch.x) * pitch.dz + (z - pitch.z) * pitch.dx;
        if (a > -3.5 && a < 10 && Math.abs(c) < 4.2) add("on the mölkky pitch", x, z);
      }
    }
    ok(it.length / 3 > 3000, `the open areas are dressed (${it.length / 3} props in ${M.openYardStats.dressed} areas)`);
    ok(!!pitch, "the mölkky pitch is placed");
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
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
