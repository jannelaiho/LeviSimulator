import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/newyeartin/cast.ts";
export * from "./src/newyeartin/wire.ts";
export * from "./src/newyeartin/kept.ts";
export { drawLump, lumpLow } from "./src/newyeartin/lump.ts";
export { GeoBag } from "./src/interiors/geo.ts";
export { SHAPES, lumpBlobs } from "./src/newyeartin/shapes.ts";
export { TinStand, FEET, BUCKET, FIRE } from "./src/newyeartin/stand.ts";
export { LADLE_EMOTE, TIN_OUT_EMOTE, castingPose } from "./src/newyeartin/pose.ts";
export { emoteToBits, emoteFromBits, isEmoting } from "./src/player/emotes.ts";
export { newPose } from "./src/npc/rig.ts";
export { pointAnchor } from "./src/place/anchors.ts";
export { setThinSolids } from "./src/world/thinSolids.ts";
export { distToWalkway, walkways, WALKWAY_HALF_W } from "./src/world/walkways.ts";
export { crowdPlaces } from "./src/season/newYear.ts";
export { activeEntries } from "./src/guide/catalogue.ts";
export { seasonAt } from "./src/season/calendar.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const seeds = Array.from({ length: 1500 }, (_, i) => i * 6661);
const shapes = Object.keys(M.SHAPES);
const count = Object.fromEntries(shapes.map((id) => [id, 0]));
for (const s of seeds) count[M.shapeOf(s)]++;
ok(
  shapes.every((id) => count[id] > 60),
  `every shape comes up often enough (${JSON.stringify(count)})`,
);
const fortunes = new Set(seeds.map((s) => M.fortuneOf(s)));
ok(fortunes.size === shapes.length * 3, `every fortune is told by some lump (${fortunes.size})`);
ok(
  [...fortunes].every((f) => f.length <= 80 && !/undefined/.test(f)),
  "a fortune fits on the subtitle strip",
);

const outline = (b) => b.map((q) => [q.x, q.y, q.z, q.r].map((n) => n.toFixed(3)).join()).join(";");
for (const id of shapes) {
  const lumps = [11, 222, 3333, 44444].map((s) => M.lumpBlobs(id, s));
  ok(
    new Set(lumps.map(outline)).size === 4 && outline(M.lumpBlobs(id, 11)) === outline(lumps[0]),
    `${id}: each seed has a lump of its own, the same for a friend`,
  );
  ok(
    lumps.every((b) => b.length < 160 && b.every((q) => Math.hypot(q.x, q.y) < 1.55 && Math.abs(q.z) < 1 && q.r > 0.02)),
    `${id}: neither too many drops nor any far away`,
  );
}

const seen = shapes.slice(0, 4);
let n = 0;
const random = () => (n += 0.6180339887) % 1;
ok(
  Array.from({ length: 200 }, () => M.freshSeed(seen, random)).every((s) => !seen.includes(M.shapeOf(s)) && M.validTin("open", [s])),
  "the next lump looks like none of the last four, and its seed may be sent",
);

const cast = (melt, out = -1) => ({ seed: 5, by: 0, melt, out });
ok(M.melted(cast(0)) === 0 && M.melted(cast(3)) > 0.1 && M.melted(cast(M.MELT_S)) === 1, "the horseshoe melts bit by bit");
ok(!M.isReady(cast(M.MELT_S - 0.1)) && M.isReady(cast(M.MELT_S)) && !M.isReady(cast(M.MELT_S, 0)), "it can be tipped once, when all of it has melted");
const left = Array.from({ length: 60 }, (_, i) => M.turnLeft(M.HOOK_S + i / 8));
ok(left.every((a, i) => !i || a <= left[i - 1]) && M.turnLeft(M.READ_S) === 0, "the lump turns ever slower and faces the front when it is read");

const pose = M.newPose();
let finite = true;
for (let t = 0; t < 12; t += 0.1) {
  M.castingPose(pose, t, t, t < M.MELT_S ? -1 : t - M.MELT_S);
  finite &&= [pose.shR, pose.elbowR, pose.torsoPitch, pose.headYaw].every(Number.isFinite);
}
ok(finite, "the pose is whole at every moment");
ok(
  [M.LADLE_EMOTE, M.TIN_OUT_EMOTE].every((id) => M.emoteFromBits(M.emoteToBits(id)) === id && M.isEmoting(M.emoteToBits(id))),
  "friends see both poses",
);

const { world, keepClear, q, places, season, props, f } = buildWorld(M);
const at = M.pointAnchor("newyear.tin");
const yaw = Math.atan2(places.square[0] - at.x, places.square[1] - at.z);
const local = (x, z) => [at.x + x * Math.cos(yaw) + z * Math.sin(yaw), at.z - x * Math.sin(yaw) + z * Math.cos(yaw)];
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const solids = M.TinStand.solids(at.x, at.z, yaw);
const feet = local(M.FEET.x, M.FEET.z);
let room = Infinity;
M.setThinSolids("tin", solids);
for (let i = 0; i < solids.length; i += 5) {
  const [x, z, r] = solids.slice(i, i + 5);
  room = Math.min(room, far([x, z], feet) - r);
  ok(M.collideDyn({ x: x + 0.05, z }, 0.3), `part ${i / 5} of the stand stops a walker`);
  ok(
    !q.collide(new M.WorldVector3(x, 0, z), r + 0.3) &&
      !keepClear.hit(x, z, r) &&
      M.distToWalkway(M.walkways(f), x, z) > M.WALKWAY_HALF_W + r &&
      [...season.stalls, ...season.trees, season.stand].every((p) => far(p, [x, z]) > 2 + r) &&
      props.knockables().every((k) => far([k.x, k.z], [x, z]) > r + 0.3),
    `part ${i / 5} of the stand has room round it`,
  );
}
ok(!M.collideDyn({ x: feet[0], z: feet[1] }, 0.3), "nothing pushes the player off the spot they cast from");
M.setThinSolids("tin", []);
ok(room > 0.35, `the player has room to stand before it (${room.toFixed(2)} m)`);
ok(
  M.crowdPlaces(places.square, () => false).every((p) => far([p.x, p.z], [at.x, at.z]) > 2.5),
  "the New Year crowd does not stand in it",
);
const heights = [];
for (let x = -2.4; x <= 1.4; x += 0.4) for (let z = -1; z <= 1.2; z += 0.4) heights.push(world.heightAt(...local(x, z)));
ok(Math.max(...heights) - Math.min(...heights) < 0.25, `the ground is level enough (${(Math.max(...heights) - Math.min(...heights)).toFixed(2)} m)`);

const stand = new M.TinStand();
const hand = new M.WorldVector3(0.2, 1, 0.5);
const c = cast(0);
const shown = (name) => {
  let out = false;
  stand.group.traverse((o) => (out ||= o === stand[name] && o.visible));
  return out;
};
stand.show(null, null);
ok(!stand.ladle.group.visible && !shown("lump") && !shown("shadow"), "nothing is cast until somebody does");
stand.show(c, hand);
ok(stand.ladle.group.visible && !shown("lump"), "the ladle is out while the tin melts");
Object.assign(c, { melt: M.MELT_S, out: M.READ_S });
stand.show(c, null);
ok(!stand.ladle.group.visible && shown("lump") && shown("shadow"), "the lump hangs there with its shadow behind it");
stand.group.matrixAutoUpdate = false;
stand.group.updateMatrixWorld(true);
const drawnShadow = (out) => {
  c.out = out;
  stand.show(c, null);
  stand.group.updateMatrixWorld();
  return stand.shadow.matrixWorld.elements.map((e) => e.toFixed(4)).join();
};
ok(drawnShadow(M.HOOK_S + 1) !== drawnShadow(M.HOOK_S + 1.3), "the drawn shadow turns with the lump");
ok(drawnShadow(M.READ_S) === drawnShadow(M.READ_S + 5), "and hangs still once it is read");
const size = stand.lump.geometry.getAttribute("position").count / 3;
let most = 0;
for (const s of shapes.flatMap((id) => seeds.filter((v) => M.shapeOf(v) === id).slice(0, 12))) {
  c.seed = s;
  stand.show(c, null);
  const g = stand.lump.geometry;
  most = Math.max(most, (g.index?.count ?? g.getAttribute("position").count) / 3);
}
ok(size > 0 && most < 4200, `a lump stays light (${Math.round(most)} triangles at most)`);
stand.dispose();

for (const [op, data, fine] of [
  ["open", [0], true],
  ["done", [9_999_999], true],
  ["leave", [], true],
  ["open", [], false],
  ["open", ["1"], false],
  ["done", [-1], false],
  ["leave", [1], false],
  ["roster", [1], false],
])
  ok(M.validTin(op, data) === fine, `${op} ${JSON.stringify(data)} is ${fine ? "taken" : "refused"}`);

{
  const s = {};
  ok(M.keptTin(s) === null && M.tinToWire(s) === 0, "a save from before the lump was kept has none");
  M.applyTinCommand(s, { winter: 2026, seed: 0 });
  ok(M.keptTin(s)?.seed === 0 && M.tinToWire(s) === 1, "seed 0 is a lump too");
  ok(M.tinLine(M.keptTin(s)) === `Your tin for 2027. ${M.fortuneOf(0)}`, "it is read as the fortune of the year that begins");
  M.applyTinCommand(s, { winter: 2026, seed: 5 });
  ok(s.tin.seed === 0, "the first of a winter stays");
  M.applyTinCommand(s, { winter: 2027, seed: 9_999_999 });
  ok(s.tin.seed === 9_999_999 && M.tinToWire(s) === 10_000_000, "the next winter's first replaces it, up to the largest seed");
  M.applyTinCommand(s, { winter: 2025, seed: 3 });
  ok(s.tin.winter === 2027 && !M.wouldKeepTin(s, { winter: 2025, seed: 3 }), "a lump cast under a clock set back does not take a later winter's place");
  const later = { tin: { v: 2, winter: 2026, lumps: [4, 5] } };
  M.applyTinCommand(later, { winter: 2027, seed: 3 });
  ok(later.tin.v === 2 && later.tin.lumps.length === 2 && M.keptTin(later) === null, "an entry of a newer game is left as it is, and shows no lump here");
  for (const cmd of [
    { winter: 2028, seed: -1 },
    { winter: 2028, seed: 1.5 },
    { winter: 2028, seed: 10_000_000 },
    { winter: "2028", seed: 1 },
    { winter: 1999, seed: 1 },
    {},
  ])
    M.applyTinCommand(s, cmd);
  ok(s.tin.winter === 2027, "a command that makes no sense keeps nothing");
  const back = JSON.parse(JSON.stringify(s));
  ok(M.keptTin(back)?.seed === 9_999_999 && M.keptTin(back).winter === 2027, "it comes back from a save");
  for (const tin of [
    null,
    7,
    "x",
    [],
    {},
    { v: 1, winter: 2026 },
    { v: 1, winter: 2026, seed: "4" },
    { v: 1, winter: 2026, seed: 1e9 },
    { v: 1, winter: 12, seed: 4 },
  ])
    ok(M.keptTin({ tin }) === null && M.tinToWire({ tin }) === 0, `a damaged entry ${JSON.stringify(tin)} counts as no lump`);
  const damaged = { tin: { v: 1, winter: 2026, seed: "4" } };
  M.applyTinCommand(damaged, { winter: 2026, seed: 8 });
  ok(damaged.tin.seed === 8, "and gives way to the next lump");
  ok(
    [0, -1, 1.5, "3", null, undefined, 10_000_001, Number.NaN].every((v) => M.tinFromWire(v) === 0),
    "a guest takes nothing odd for a lump",
  );
  ok(M.tinFromWire(1) === 1 && M.tinFromWire(10_000_000) === 10_000_000, "and takes every real one");
  ok(M.seedOfToken(M.tinToken(1)) === 0 && M.seedOfToken(M.tinToken(10_000_000)) === 9_999_999, "the shelf's list carries the seed");
  ok(
    ["tin", "tin0", "tin-4", "tin10000001", "tin1e3", "boot", "tin 4", ""].every((w) => M.seedOfToken(w) === null),
    "and nothing else is read as one",
  );
  const b = new M.GeoBag();
  M.drawLump(b, 4242, 0.085);
  const box = { lo: Infinity, hi: -Infinity };
  b.build({}).traverse((o) => {
    const p = o.geometry?.attributes.position;
    for (let i = 0; p && i < p.count; i++) {
      box.lo = Math.min(box.lo, p.getX(i), p.getY(i));
      box.hi = Math.max(box.hi, p.getX(i), p.getY(i));
    }
  });
  ok(box.lo > -0.13 && box.hi < 0.13 && box.hi - box.lo > 0.08, "a lump drawn small is small");
  ok(
    M.keepsUnderDate(false, "levi.example") && !M.keepsUnderDate(true, "levi.example") && !M.keepsUnderDate(true, undefined),
    "under a date moved by hand a player's lump is not kept",
  );
  ok(M.keepsUnderDate(true, "localhost") && M.keepsUnderDate(true, "127.0.0.1"), "but a local test may keep one");
  const lowest = (seed) => {
    const bag = new M.GeoBag();
    M.drawLump(bag, seed, 0.085);
    let low = Infinity;
    bag.build({}).traverse((o) => {
      const p = o.geometry?.attributes.position;
      for (let i = 0; p && i < p.count; i++) low = Math.min(low, p.getY(i));
    });
    return low;
  };
  let off = 0;
  let span = [0, -9];
  for (const id of shapes)
    for (const seed of seeds.filter((v) => M.shapeOf(v) === id).slice(0, 8)) {
      const low = M.lumpLow(seed);
      off = Math.max(off, Math.abs(lowest(seed) - low * 0.085));
      span = [Math.min(span[0], low), Math.max(span[1], low)];
    }
  ok(off < 0.004, `every shape's lowest point is known to within ${(off * 1000).toFixed(1)} mm, so none floats over its foot on the shelf`);
  ok(span[0] > -1.4 && span[1] < -0.15 && span[1] - span[0] > 0.3, "flat shapes reach less far down than tall ones");
}

ok(M.seasonAt(Date.UTC(2026, 11, 27, 10)).id === "nye" && M.seasonAt(Date.UTC(2027, 0, 6, 10)).id === "nye", "27 December to 6 January are the season");
ok(M.seasonAt(Date.UTC(2026, 11, 26, 10)).id !== "nye" && M.seasonAt(Date.UTC(2027, 0, 7, 10)).id !== "nye", "the days around it are not");

process.exit(bad ? 1 : 0);
