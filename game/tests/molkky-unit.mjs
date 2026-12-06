// Node unit checks for the mölkky pitch (src/minigames/molkkyPitch.ts, molkkyGround.ts): a knocked pin or the mölkky
// sliding into something stops short of it, a lob coming down into something lands beside it, a pin is never stood up
// inside anything, another pin or off the field, a pitch with something in it is passed over; then the pitch the game
// picks in the world built from public/world as the game builds it, after the rental huts and the season's
// decorations: checked clear without the game's own tests, the sign beside it, and those placed where they always were.
// The forest (trees) needs the browser's image decoding: the e2e test (tests/e2e/tests/molkky.mjs) covers trees.
//   node tests/molkky-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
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
export { lakeAt } from "./src/sim/iceField.ts";
export { placeHuts } from "./src/player/skiHire.ts";
export { seasonSpots } from "./src/season/mount.ts";
export * as P from "./src/minigames/molkkyPitch.ts";
export { pitchGround } from "./src/minigames/molkkyGround.ts";
export { takeSpot, clearTakenSpots } from "./src/world/takenSpots.ts";
export { XC_ENABLED, TUIKKU_ENABLED } from "./src/flags.ts";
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
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { P } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
/** seeded 0..1 (mulberry32), so a failure can be run again */
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---- a knocked pin sliding into something
{
  const tree = { x: 1, z: 0, r: 0.3 };
  const CLEAR = 0.1;
  const blocked = (x, z) => Math.hypot(x - tree.x, z - tree.z) < tree.r + CLEAR;
  const d = P.slideDistance(0, 0, 1, 0, 2, () => true, blocked);
  ok(d > 0.5 && d <= 0.6, `a pin skidding 2 m at a trunk 1 m off stops short of it (${d.toFixed(2)} m)`);
  ok(!blocked(d, 0), "where it stops is clear of the trunk");
  ok(P.slideDistance(0, 0, 0, 1, 0.8, () => true, blocked) === 0.8, "a pin skidding past the trunk goes its whole way");
  ok(P.slideDistance(0.65, 0, 1, 0, 1, () => true, blocked) === 0, "a pin already against the trunk does not move into it");
  const f = { x: 0, z: 0, dx: 0, dz: 1 };
  const e = P.slideDistance(
    0,
    P.PITCH_FRONT - 0.6,
    0,
    1,
    2,
    (x, z) => P.inField(f, x, z),
    () => false,
  );
  ok(P.inField(f, 0, P.PITCH_FRONT - 0.6 + e) && e < 0.25, `a pin skidding off the far end stops at the field's edge (${e.toFixed(2)} m)`);
  const s = P.slideDistance(
    P.PITCH_HALF - 0.6,
    5,
    1,
    0,
    2,
    (x, z) => P.inField(f, x, z),
    () => false,
  );
  ok(P.inField(f, P.PITCH_HALF - 0.6 + s, 5) && s < 0.25, "and at its side");
}

// ---- pins never stand inside anything: many knocks in a field with things in it
{
  const r = rng(7);
  let inside = 0,
    off = 0,
    unfree = 0,
    n = 0;
  for (let trial = 0; trial < 300; trial++) {
    const yaw = r() * Math.PI * 2;
    const f = { x: r() * 100 - 50, z: r() * 100 - 50, dx: Math.cos(yaw), dz: Math.sin(yaw) };
    const rx = -f.dz,
      rz = f.dx;
    // round things (trunks, poles) and boxes (benches, boards) inside the field, as if something came in since
    const things = [];
    for (let i = 0; i < 4; i++) {
      const a = P.FIELD_NEAR + r() * (P.PITCH_FRONT - P.FIELD_NEAR),
        l = (r() * 2 - 1) * P.PITCH_HALF;
      things.push({ x: f.x + f.dx * a + rx * l, z: f.z + f.dz * a + rz * l, r: 0.05 + r() * 0.6, box: r() < 0.4, yaw: r() * 3 });
    }
    const hit = (x, z, c) =>
      things.some((t) => {
        const ox = x - t.x,
          oz = z - t.z;
        if (!t.box) return Math.hypot(ox, oz) < t.r + c;
        const lx = ox * Math.cos(t.yaw) - oz * Math.sin(t.yaw),
          lz = ox * Math.sin(t.yaw) + oz * Math.cos(t.yaw);
        return Math.abs(lx) < t.r * 2 + c && Math.abs(lz) < t.r * 0.5 + c;
      });
    const field = (x, z) => P.inField(f, x, z);
    const blocked = (x, z) => hit(x, z, 0.1);
    const free = (x, z) => field(x, z) && !blocked(x, z);
    const spot = { x: 0, z: 0 };
    for (let k = 0; k < 20; k++) {
      // a standing pin somewhere free, knocked any way, as far as a hard throw sends one
      const a = P.FIELD_NEAR + r() * (P.PITCH_FRONT - P.FIELD_NEAR),
        l = (r() * 2 - 1) * P.PITCH_HALF;
      const x = f.x + f.dx * a + rx * l,
        z = f.z + f.dz * a + rz * l;
      if (!free(x, z)) continue;
      const fa = r() * Math.PI * 2;
      const d = P.slideDistance(x, z, Math.cos(fa), Math.sin(fa), 0.12 + r() * 0.9, field, blocked);
      const ex = x + Math.cos(fa) * d,
        ez = z + Math.sin(fa) * d;
      n++;
      if (hit(ex, ez, 0)) inside++;
      if (!field(ex, ez)) off++;
      // the stand-up rule when the spot is taken anyway: a pin wanted inside a thing goes to the nearest free spot
      const wx = things[k % 4].x,
        wz = things[k % 4].z;
      if (P.restSpot(wx, wz, free, spot) && !free(spot.x, spot.z)) unfree++;
    }
  }
  ok(n > 3000, `knocked pins tried (${n})`);
  ok(inside === 0, `no knocked pin comes to rest inside a trunk, pole or box (${inside})`);
  ok(off === 0, `no knocked pin leaves the field (${off})`);
  ok(unfree === 0, `a pin stood up where something stands goes to a free spot instead (${unfree})`);
  const a = { x: 0, z: 0 },
    b = { x: 0, z: 0 };
  const taken = (x, z) => Math.hypot(x - 3, z - 3) > 0.75;
  P.restSpot(3, 3, taken, a);
  P.restSpot(3, 3, taken, b);
  ok(a.x === b.x && a.z === b.z && Math.abs(Math.hypot(a.x - 3, a.z - 3) - 0.8) < 0.01, "the free spot is the nearest one, the same every time");
}

// ---- the mölkky lobbed over a spruce's skirt comes down beside it, not in it
{
  const f = { x: 0, z: 0, dx: 0, dz: 1 };
  const LOW = 1.6;
  const tree = { x: 0, z: 6, r: 1.5 };
  const free = (x, z) => Math.hypot(x - tree.x, z - tree.z) >= tree.r + 0.06;
  ok(P.stickStep(f, 0, 4.4, 3, 0, 4.6, 1.2, false, LOW, free) === P.STICK_SETTLE, "coming down into the skirt from above settles it");
  ok(P.stickStep(f, 0, 4.3, 0.8, 0, 4.5, 0.8, false, LOW, free) === P.STICK_BOUNCE, "flying into it low glances back off");
  ok(P.stickStep(f, 0, 4.3, 0.03, 0, 4.5, 0.03, true, LOW, free) === P.STICK_STOP, "sliding into it stops");
  ok(P.stickStep(f, 0, 4.3, 3, 0, 4.5, 2.8, false, LOW, free) === P.STICK_MOVE, "high above it, it flies on");
  ok(P.stickStep(f, 3.1, 2, 0.03, 3.3, 2, 0.03, true, LOW, () => true) === P.STICK_STOP, "sliding off the pitch's side stops at the edge");
  // whole lobs, as molkky.ts steps them, launched at every power over the tree: none comes to rest inside it. A lob
  // tops out about 1.3 m over flat ground, so the skirt here counts as low only under 0.8 m (as over ground that falls
  // away), which sends most of them over it and down into it
  const LOB_LOW = 0.8;
  let inside = 0,
    settled = 0;
  const rest = { x: 0, z: 0 };
  for (let k = 0; k <= 40; k++) {
    const sp = 4.2 + (9.5 - 4.2) * (k / 40);
    let x = 0,
      z = 0,
      y = 0.55,
      vx = 0,
      vz = sp * Math.cos(0.42),
      vy = sp * Math.sin(0.42),
      landed = false;
    for (let t = 0; t < 4; t += 1 / 120) {
      if (!landed) vy -= 9.81 / 120;
      const nx = x + vx / 120,
        nz = z + vz / 120,
        ny = y + vy / 120;
      const what = P.stickStep(f, x, z, y, nx, nz, ny, landed, LOB_LOW, free);
      if (what === P.STICK_SETTLE) {
        settled++;
        if (P.restSpot(nx, nz, free, rest)) (x = rest.x), (z = rest.z);
        y = 0;
        vx = vy = vz = 0;
      } else if (what === P.STICK_BOUNCE) (vx *= -0.25), (vz *= -0.25);
      else if (what === P.STICK_STOP) vx = vz = 0;
      else (x = nx), (z = nz);
      y += vy / 120;
      if (y <= 0) {
        y = 0;
        vy = 0;
        if (!landed) (landed = true), (vx *= 0.45), (vz *= 0.45);
        const hs = Math.hypot(vx, vz),
          ns = Math.max(0, hs - 7 / 120);
        if (hs > 0) (vx *= ns / hs), (vz *= ns / hs);
      }
    }
    if (!free(x, z)) inside++;
  }
  ok(settled > 0 && inside === 0, `no lob over the spruce comes to rest inside its skirt (${inside} of 41; ${settled} came down into it)`);
}

// ---- a mölkky lobbed deep into a big roof goes back to where it was last free
{
  const f = { x: 0, z: 0, dx: 0, dz: 1 };
  const LOW = 0.8;
  // a roof 40 m wide, 20 m deep: the middle is far further in than restSpot searches (3 m)
  const roof = { x0: -20, x1: 20, z0: 4, z1: 24 };
  const inRoof = (x, z) => x > roof.x0 - 0.06 && x < roof.x1 + 0.06 && z > roof.z0 - 0.06 && z < roof.z1 + 0.06;
  const free = (x, z) => !inRoof(x, z);
  let x = 0,
    z = 0,
    y = 0.55,
    lastX = 0,
    lastZ = 0,
    vx = 0,
    vz = 7,
    vy = 4,
    landed = false,
    resting = false,
    settles = 0,
    searches = 0;
  const out = { x: 0, z: 0 };
  // as molkky.ts steps it: the search is counted by wrapping the ok test it is given
  const counted = (px, pz) => (searches++, free(px, pz));
  let searchRuns = 0;
  for (let t = 0; t < 4; t += 1 / 120) {
    if (!landed) vy -= 9.81 / 120;
    const nx = x + vx / 120,
      nz = z + vz / 120,
      ny = y + vy / 120;
    // the roof deck is 4 m up: the stick is "over the ground" only by its own height here, as over a roof it comes down into it
    const what = resting ? P.STICK_STOP : P.stickStep(f, x, z, y, nx, nz, ny, landed, LOW, free);
    if (what === P.STICK_SETTLE) {
      settles++;
      const before = searches;
      P.settleSpot(nx, nz, lastX, lastZ, counted, out);
      if (searches > before) searchRuns++;
      x = out.x;
      z = out.z;
      y = 0;
      vx = vy = vz = 0;
      resting = true;
    } else if (what === P.STICK_BOUNCE) (vx *= -0.25), (vz *= -0.25);
    else if (what === P.STICK_STOP) vx = vz = 0;
    else {
      x = nx;
      z = nz;
      if (free(nx, nz)) (lastX = nx), (lastZ = nz);
    }
    y += vy / 120;
    if (y <= 0) {
      y = 0;
      vy = 0;
      landed = true;
    }
  }
  ok(inRoof(10, 14) && !inRoof(lastX, lastZ), "the stick's last free point is outside the roof");
  ok(settles === 1, `it settles once (${settles})`);
  ok(searchRuns === 1, `the search runs once per settle (${searchRuns})`);
  ok(!inRoof(x, z) && y === 0, `it ends outside the roof, on the ground (${x.toFixed(2)}, ${z.toFixed(2)})`);
  // straight at the fallback: five metres inside, no free spot within reach, the last free point is used
  const o2 = { x: 99, z: 99 };
  P.settleSpot(0, 9, 0, 3.9, free, o2);
  ok(o2.x === 0 && o2.z === 3.9, "five metres inside a roof it goes back to the last free point");
  P.settleSpot(0, 4.5, 0, 3.9, free, o2);
  ok(inRoof(0, 4.5) && !inRoof(o2.x, o2.z) && Math.hypot(o2.x, o2.z - 4.5) <= 3, "near an edge it still takes the nearest free spot");
}

// ---- pins stood up at the same spot keep a pin's width between them
{
  const f = { x: 0, z: 0, dx: 0, dz: 1 };
  const SPACING = 0.085;
  // all twelve skid against the same trunk at the far edge of the field
  const trunk = { x: 0.5, z: P.PITCH_FRONT - 0.2, r: 0.4 };
  const pins = Array.from({ length: 12 }, (_, i) => ({ n: i + 1, x: 0.5, z: P.PITCH_FRONT - 0.9, up: false }));
  const solid = (x, z) => Math.hypot(x - trunk.x, z - trunk.z) < trunk.r + 0.1;
  const free = (x, z) => P.inField(f, x, z) && !solid(x, z) && P.clearOfPins(x, z, pins, SPACING);
  const spot = { x: 0, z: 0 };
  for (const p of pins) {
    const d = P.slideDistance(p.x, p.z, 0, 1, 1.2, (x, z) => P.inField(f, x, z), solid);
    if (P.restSpot(p.x, p.z + d, free, spot)) (p.x = spot.x), (p.z = spot.z);
    p.up = true;
  }
  let close = 0;
  for (let i = 0; i < pins.length; i++)
    for (let j = i + 1; j < pins.length; j++) if (Math.hypot(pins[i].x - pins[j].x, pins[i].z - pins[j].z) < SPACING - 1e-9) close++;
  ok(close === 0, `twelve pins stopped at one trunk stand a pin's width apart (${close} pairs too close)`);
  ok(
    pins.every((p) => !solid(p.x, p.z) && P.inField(f, p.x, p.z)),
    "none inside the trunk or off the field",
  );
  const formation = [
    { x: 0, z: 0, up: true },
    { x: 0.088, z: 0, up: true },
  ];
  ok(
    P.clearOfPins(0.088 * 2, 0, formation, SPACING) && !P.clearOfPins(0.12, 0, formation, SPACING),
    "the formation's spacing counts as clear, closer does not",
  );
}

// ---- the pitch search passes over a pitch with something in it
{
  const flat = { open: () => true, free: () => true, height: () => 0 };
  const f = { x: 0, z: 0, dx: 0, dz: 1 };
  ok(P.pitchClear(flat, f), "an empty flat pitch is clear");
  // the tree in the report: a snow-loaded spruce 1.6 m behind the pins
  const tree = (tx, tz, r) => ({ ...flat, free: (x, z, pr) => Math.hypot(x - tx, z - tz) >= pr + r });
  ok(!P.pitchClear(tree(0.4, 5.1, 1.5), f), "a spruce behind the pins rules the pitch out");
  ok(!P.pitchClear(tree(P.PITCH_HALF + 0.3, 7, 0.06), f), "so does a sign post at its side");
  ok(P.pitchClear(tree(P.PITCH_HALF + 1.5, 4, 0.06), f), "a post well beside it does not");
  ok(!P.pitchClear({ ...flat, height: (x, z) => z * 0.05 }, f), "a slope over 0.45 m along the pitch rules it out");
  ok(!P.pitchClear({ ...flat, open: (x, z) => !(z > -2.3 && z < -1.6) }, f), "a road across the back of it rules it out");
  // only one corner of the ring is clear: the search finds it, and the pitch it gives is clear
  const okAt = (x, z) => Math.hypot(x - 40, z - 0) < 14;
  const g = { open: (x, z) => okAt(x, z), free: () => true, height: () => 0 };
  const p = P.findPitch(g, 0, 0);
  ok(!!p && P.pitchClear(g, p), `the search finds the one clear spot (${p ? `${p.x.toFixed(1)}, ${p.z.toFixed(1)}` : "none"})`);
  const q = P.findPitch(g, 0, 0);
  ok(!!q && q.x === p.x && q.z === p.z && q.dx === p.dx, "and the same one every time");
  ok(P.findPitch({ ...g, open: () => false }, 0, 0) === null, "no pitch where nothing is clear");
  const sign = { x: 0, z: 0 };
  P.signSpot(flat, f, sign);
  ok(!P.onPitch(f, sign.x, sign.z, -0.3), `the sign stands outside the pitch (${sign.x.toFixed(2)}, ${sign.z.toFixed(2)})`);
}

// ---- the world: the pitch the game picks
{
  const buildWorld = () => {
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
    const info = console.info;
    console.info = noop;
    // the same steps, in the same order, as loadWorld (src/world/index.ts) up to the queries the placement reads
    const town = new M.Town(hf, f, q, glow, [], terrain.uniforms);
    if (M.TUIKKU_ENABLED) M.TuikkuSite.create(hf, f, q, glow, [], terrain.uniforms, town.group);
    const xc = M.XC_ENABLED ? new M.XcTracks(hf, f, glow, [], terrain.uniforms, terrain.heightTex, terrain.detailTex) : null;
    if (xc)
      for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
        l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
    const keepClear = new M.KeepClear();
    keepClear.doors(town.doors, f.venues);
    const props = new M.Props(hf, f, q, town, glow, [], terrain.uniforms, keepClear);
    new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
    props.finishOpenYards();
    const roads = new M.RoadSurface(hf, f, q, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
    if (xc)
      for (const t of xc.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, M.XC_LIFT);
    const jumps = new M.SlopeJumps(hf, f, (x, z, r) => q.obstacleNear(x, z, r));
    console.info = info;
    return {
      q,
      props,
      world: {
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
      },
    };
  };
  /** the placers that run before the pitch, as the game runs them, reporting the ground they take as they do there */
  const placeTheRest = (world) => {
    const info = console.info;
    console.info = noop;
    const places = M.buildPlaces(world);
    // skiHire.ts SkiHire: each hut keeps 4 m; season/mount.ts SeasonWx: stall 1.7, spruce 1.3, deckchair 0.6, stand 1.4
    const huts = M.placeHuts(world);
    for (const h of huts) M.takeSpot(h.x, h.z, 4);
    const season = M.seasonSpots(world, places);
    for (const [x, z] of season.stalls) M.takeSpot(x, z, 1.7);
    for (const [x, z] of season.trees) M.takeSpot(x, z, 1.3);
    for (const [x, z] of season.chairs) M.takeSpot(x, z, 0.6);
    M.takeSpot(season.stand[0], season.stand[1], 1.4);
    console.info = info;
    return { huts, season };
  };
  M.clearTakenSpots();
  const { q, props, world } = buildWorld();
  const { huts, season } = placeTheRest(world);
  const t0 = performance.now();
  const f = M.P.findPitch(M.pitchGround(world, false), props.square[0], props.square[1]);
  const ms = performance.now() - t0;
  ok(
    !!f,
    `the mölkky pitch is found (${f ? `${f.x.toFixed(1)}, ${f.z.toFixed(1)}, heading ${Math.atan2(f.dz, f.dx).toFixed(2)}` : "none"}; ${ms.toFixed(0)} ms)`,
  );
  if (f) {
    const rx = -f.dz,
      rz = f.dx;
    const kn = props.knockables();
    const probe = { x: 0, y: 0, z: 0 };
    let road = 0,
      solid = 0,
      knock = 0,
      lo = Number.POSITIVE_INFINITY,
      hi = Number.NEGATIVE_INFINITY;
    const near = [];
    for (let a = -P.PITCH_BACK; a <= P.PITCH_FRONT + 1e-6; a += 0.25)
      for (let l = -P.PITCH_HALF; l <= P.PITCH_HALF + 1e-6; l += 0.25) {
        const x = f.x + f.dx * a + rx * l,
          z = f.z + f.dz * a + rz * l;
        if (world.isOnRoad(x, z) || world.pisteAt(x, z) || M.lakeAt(world.features, x, z)) road++;
        probe.x = x;
        probe.z = z;
        if (q.collide(probe, 0.05)) solid++;
        for (const k of kn) {
          // a knockable's centre line (benches, boards, signs, bins, fences, parked cars): its hit radius round it
          const c = Math.cos(k.yaw),
            s = -Math.sin(k.yaw);
          const t = Math.max(-k.hw, Math.min(k.hw, (x - k.x) * c + (z - k.z) * s));
          if (Math.hypot(x - k.x - c * t, z - k.z - s * t) < k.r) {
            knock++;
            if (near.length < 4) near.push(`${k.kind} ${k.id}`);
          }
        }
        const y = world.heightAt(x, z);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    ok(road === 0, `no road, piste or lake on the pitch (${road})`);
    ok(solid === 0, `no building or solid prop on the pitch (${solid})`);
    ok(knock === 0, `no sign, board, bench, bin, fence or parked car on the pitch (${knock}${near.length ? `: ${near.join(", ")}` : ""})`);
    ok(hi - lo < 0.45, `the pitch is flat (${(hi - lo).toFixed(2)} m)`);
    let door = 0;
    for (let a = -P.PITCH_BACK; a <= P.PITCH_FRONT; a += 0.5)
      for (let l = -P.PITCH_HALF; l <= P.PITCH_HALF; l += 0.5) if (world.keepClear.hit(f.x + f.dx * a + rx * l, f.z + f.dz * a + rz * l, 0)) door++;
    ok(door === 0, "the pitch is not in front of a door or a counter");

    // the sign beside it
    const sign = { x: 0, z: 0 };
    M.P.signSpot(M.pitchGround(world, false), f, sign);
    ok(!M.P.onPitch(f, sign.x, sign.z, -0.3), "the mölkky sign stands outside the pitch");
    ok(!kn.some((k) => Math.hypot(k.x - sign.x, k.z - sign.z) < k.r + k.hw + 0.3), "and not in another sign, board or bench");

    // what was placed before it is where it was, and keeps its room
    const on = (list, r) => list.filter(([x, z]) => M.P.onPitch(f, x, z, -r)).length;
    ok(season.trees.length >= 20 && on(season.trees, 1.5) === 0, `no Christmas spruce on the pitch (${on(season.trees, 1.5)} of ${season.trees.length})`);
    ok(on(season.chairs, 0.6) === 0 && on(season.stalls, 1.7) === 0 && on([season.stand], 1.4) === 0, "no deckchair, market stall or fireworks stand on it");
    let nearHut = 0;
    for (let a = -P.PITCH_BACK; a <= P.PITCH_FRONT + 1e-6; a += 0.25)
      for (let l = -P.PITCH_HALF; l <= P.PITCH_HALF + 1e-6; l += 0.25)
        for (const h of huts) if (Math.hypot(f.x + f.dx * a + rx * l - h.x, f.z + f.dz * a + rz * l - h.z) < 4) nearHut++;
    ok(nearHut === 0, "the pitch keeps 4 m from every rental hut");
    const front = huts.find((h) => /Front Slope/.test(h.name));
    ok(
      !!front && Math.hypot(front.x + 1346.0, front.z + 1646.6) < 0.1,
      `the Front Slope hut stands where it always did, -1346.0, -1646.6 (${front ? `${front.x.toFixed(1)}, ${front.z.toFixed(1)}` : "none"})`,
    );
    // and the huts in a world with no mölkky at all land in the same places
    M.clearTakenSpots();
    const plain = placeTheRest(buildWorld().world);
    ok(
      plain.huts.length === huts.length && plain.huts.every((h, i) => h.x === huts[i].x && h.z === huts[i].z && h.yaw === huts[i].yaw),
      `the rental huts land where they do without the pitch (${huts.length})`,
    );
    ok(
      plain.season.trees.length === season.trees.length && plain.season.trees.every((t, i) => t[0] === season.trees[i][0] && t[1] === season.trees[i][1]),
      "and so do the Christmas spruces",
    );
  }
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
