// Node unit checks for the outdoor seats (src/world/seats.ts) and the seated pose (src/player/sit.ts benchLegs): the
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
export { placeHuts } from "./src/player/skiHire.ts";
export { seasonSpots } from "./src/season/mount.ts";
export { XC_ENABLED, TUIKKU_ENABLED } from "./src/flags.ts";
export { TuikkuSite } from "./src/world/tuikku.ts";
export { isHotTubSeat, seatsNear, slotsOf, slotAt, slotHeight, sittable, SEAT_H_MIN, SEAT_H_MAX } from "./src/world/seats.ts";
export { benchLegs, HIP_ON_SEAT, SEAT_FRONT } from "./src/player/sit.ts";
export { standSpot } from "./src/sim/sit.ts";
export { kindOf } from "./src/npc/sitSchedule.ts";
export { newPose, HIP_H, THIGH, SHIN } from "./src/npc/rig.ts";
export { bareLook, playerLook } from "./src/npc/look.ts";
export { F, MODES, validState } from "./src/net/protocol.ts";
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
const { THREE } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const dressed = M.playerLook();
  const bathing = M.bareLook(dressed);
  ok(M.isHotTubSeat("y:hotTubs:oy:0:0") && !M.isHotTubSeat("y:picnic:oy:0"), "only stable hot-tub seat ids select the bathing outfit");
  ok(
    bathing.bare && bathing.jacket.equals(dressed.skin) && bathing.pants !== dressed.pants && !dressed.bare,
    "the bathing outfit is cached skin-and-towel state without changing the outfit underneath",
  );
  const state = [0, 0, 0, 0, M.MODES.indexOf("walk"), 0, 0, M.F.seated | M.F.bathing, 0, 0, 0, ""];
  ok(M.validState(state)?.[7] === (M.F.seated | M.F.bathing), "the wire keeps the hot-tub bathing bit");
}

{
  const ankle0 = M.HIP_H - M.THIGH - M.SHIN;
  const p = M.newPose();
  let hipOff = 0,
    below = 0,
    floating = 0,
    intoSeat = 0,
    lift = 0;
  const worst = { below: "", floating: "", intoSeat: "" };
  for (let h = M.SEAT_H_MIN; h <= M.SEAT_H_MAX + 1e-9; h += 0.025)
    for (const scale of [0.55, 0.7, 0.88, 1, 1.1])
      for (const sway of [0, 0.5, 1]) {
        M.benchLegs(p, h, scale, sway, 1 - sway);
        const hip = (M.HIP_H - p.crouch) * scale;
        hipOff = Math.max(hipOff, Math.abs(hip - (h + 0.1)));
        for (const [a, k, sw] of [
          [p.hipL, p.kneeL, sway],
          [p.hipR, p.kneeR, 1 - sway],
        ]) {
          const ankle = hip - (M.THIGH * Math.cos(a) + M.SHIN * Math.cos(a - k)) * scale;
          const over = ankle - ankle0 * scale;
          if (over < -1e-6) {
            below++;
            worst.below = `h ${h.toFixed(2)} scale ${scale} ${over.toFixed(3)} m`;
          }
          if (scale >= 1 && h <= 0.54 && sw === 0 && over > 0.01) {
            floating++;
            worst.floating = `h ${h.toFixed(2)} scale ${scale} ${over.toFixed(3)} m`;
          }
          if (scale >= 0.88) lift = Math.max(lift, over);
          if (k > a + 1e-9) below++;
          if (M.SEAT_FRONT / Math.tan(a) > M.HIP_ON_SEAT + 1e-9) {
            intoSeat++;
            worst.intoSeat = `h ${h.toFixed(2)} scale ${scale} hip angle ${a.toFixed(2)}`;
          }
        }
      }
  ok(hipOff < 1e-6, `the hips are on the seat for every height and size (worst ${hipOff.toExponential(1)} m)`);
  ok(below === 0, `no foot below the ground, no knee bent backwards${worst.below ? `: ${worst.below}` : ""}`);
  ok(floating === 0, `a grown-up's resting foot is on the ground on seats up to 0.54 m${worst.floating ? `: ${worst.floating}` : ""}`);
  ok(lift < 0.14, `a grown-up's foot stays near the ground on the highest seat, moved forward or not (up to ${lift.toFixed(3)} m)`);
  ok(intoSeat === 0, `the thighs stay on the seat out to its front edge, never through it${worst.intoSeat ? `: ${worst.intoSeat}` : ""}`);
  M.benchLegs(p, 0.48, 0.6, 0, 0);
  ok(p.kneeL <= p.hipL, "a child on a bench sits with its thighs on it and its feet dangling");
}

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
const tuikku = M.TUIKKU_ENABLED ? M.TuikkuSite.create(hf, f, q, glow, lights, terrain.uniforms, town.group) : null;
const xc = M.XC_ENABLED ? new M.XcTracks(hf, f, glow, lights, terrain.uniforms, terrain.heightTex, terrain.detailTex) : null;
if (xc)
  for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
    l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
const keepClear = new M.KeepClear();
keepClear.doors(town.doors, f.venues);
const props = new M.Props(hf, f, q, town, glow, lights, terrain.uniforms, keepClear);
const yards = new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
props.finishOpenYards();
const roads = new M.RoadSurface(hf, f, q, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
if (xc) for (const t of xc.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, M.XC_LIFT);
const jumps = new M.SlopeJumps(hf, f, (x, z, r) => q.obstacleNear(x, z, r));
const heightAt = (x, z) => hf.heightAt(x, z) + jumps.bump(x, z) + roads.deck.at(x, z);
const world = {
  meta,
  features: f,
  stats: { square: props.square },
  heightAt,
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
M.placeHuts(world);
const season = M.seasonSpots(world, places);
console.info = info;

const meshes = [];
const scene = new THREE.Group();
for (const g of [props.group, yards.group, xc?.group, tuikku?.group]) if (g) scene.add(g);
scene.updateMatrixWorld(true);
scene.traverse((o) => {
  if (o.isMesh) meshes.push(o);
});
// Every ray here points straight down, so index the drawn triangles by the 1 m ground cells they cover and test
// only the cell's: three.js's Raycaster tries every triangle of every chunk mesh it passes, ~30 s for these rays.
const CELL = 1;
const cells = new Map();
const tris = [];
const cellKey = (i, k) => i * 65536 + k;
{
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    m = new THREE.Matrix4(),
    im = new THREE.Matrix4();
  const addTri = (ax, ay, az, bx, by, bz, cx, cy, cz, side) => {
    const t = tris.length;
    tris.push({ a: new THREE.Vector3(ax, ay, az), b: new THREE.Vector3(bx, by, bz), c: new THREE.Vector3(cx, cy, cz), side });
    const i0 = Math.floor(Math.min(ax, bx, cx) / CELL),
      i1 = Math.floor(Math.max(ax, bx, cx) / CELL),
      k0 = Math.floor(Math.min(az, bz, cz) / CELL),
      k1 = Math.floor(Math.max(az, bz, cz) / CELL);
    for (let i = i0; i <= i1; i++)
      for (let k = k0; k <= k1; k++) {
        const key = cellKey(i, k);
        const l = cells.get(key);
        if (l) l.push(t);
        else cells.set(key, [t]);
      }
  };
  for (const mesh of meshes) {
    const g = mesh.geometry,
      pos = g.attributes.position,
      idx = g.index;
    if (g.morphAttributes.position || mesh.isSkinnedMesh) throw new Error(`topBetween: ${mesh.name || "a mesh"} is morphed or skinned`);
    const mats = Array.isArray(mesh.material) ? mesh.material : null;
    const groups = mats ? g.groups : [{ start: 0, count: Infinity, materialIndex: -1 }];
    const n = mesh.isInstancedMesh ? mesh.count : 1;
    for (let inst = 0; inst < n; inst++) {
      m.copy(mesh.matrixWorld);
      if (mesh.isInstancedMesh) m.multiply(im.fromArray(mesh.instanceMatrix.array, inst * 16));
      for (const gr of groups) {
        const side = (mats ? mats[gr.materialIndex] : mesh.material)?.side;
        if (side === undefined) continue;
        const total = idx ? idx.count : pos.count;
        const start = Math.max(gr.start, g.drawRange.start),
          end = Math.min(total, gr.start + gr.count, g.drawRange.start + g.drawRange.count);
        for (let j = start; j + 2 < end; j += 3) {
          const ia = idx ? idx.getX(j) : j,
            ib = idx ? idx.getX(j + 1) : j + 1,
            ic = idx ? idx.getX(j + 2) : j + 2;
          a.fromBufferAttribute(pos, ia).applyMatrix4(m);
          b.fromBufferAttribute(pos, ib).applyMatrix4(m);
          c.fromBufferAttribute(pos, ic).applyMatrix4(m);
          addTri(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, side);
        }
      }
    }
  }
}
const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
const hit = new THREE.Vector3();
/** the highest drawn surface a ray from y1 straight down meets before y0 (three.js Mesh.raycast's face rules), or null */
const topBetween = (x, z, y1, y0) => {
  ray.origin.set(x, y1, z);
  const l = cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  let best = null;
  for (const ti of l ?? []) {
    const t = tris[ti];
    const r =
      t.side === THREE.BackSide ? ray.intersectTriangle(t.c, t.b, t.a, true, hit) : ray.intersectTriangle(t.a, t.b, t.c, t.side === THREE.FrontSide, hit);
    if (r && y1 - r.y >= 0 && y1 - r.y <= y1 - y0 && (best === null || r.y > best)) best = r.y;
  }
  return best;
};

/** metres the drawn surface may lie below / above the seat height a sitter is posed at: the slats under a snow or
 * fur cushion that the sitter sinks into */
const SURFACE_BELOW = 0.04;
const SURFACE_ABOVE = 0.09;
const seats = [...M.seatsNear(0, 0, 1e5)];
const fam = (key) =>
  /^b\d/.test(key) ? "street bench" : key.split(":")[0] === "y" ? `${key.includes(":oy") ? "open yard" : "yard"} ${key.split(":")[1]}` : key.split(":")[0];
const families = new Map();
const tally = (key, what, msg) => {
  const k = fam(key);
  const e = families.get(k) ?? { slots: 0, taken: 0, offSeat: 0, inBody: 0, decor: 0, ex: [] };
  families.set(k, e);
  if (!what) return e;
  e[what]++;
  if (e.ex.length < 3) e.ex.push(msg);
  return e;
};
const decor = [
  ["Christmas tree", season.trees, 1.5],
  ["market stall", season.stalls, 1.8],
  ["deckchair", season.chairs, 0.9],
  ["fireworks stand", [season.stand], 1.8],
];
let slots = 0,
  taken = 0;
for (const s of seats)
  for (let i = 0, n = M.slotsOf(s); i < n; i++) {
    const p = M.slotAt(s, i);
    const g = heightAt(p.x, p.z);
    const h = M.slotHeight(s, g);
    const tub = s.key.startsWith("y:hotTubs:");
    const e = tally(s.key);
    e.slots++;
    slots++;
    if (!M.sittable(h)) continue;
    e.taken++;
    taken++;
    const key = `${s.key}:${i}`;
    const top = tub ? topBetween(p.x, p.z, g + 0.9, g + h - SURFACE_BELOW) : topBetween(p.x, p.z, g + h + 0.15, g + 0.05);
    if (tub ? top === null || top < g + h + 0.25 || top > g + h + 0.33 : top === null || top < g + h - SURFACE_BELOW || top > g + h + SURFACE_ABOVE)
      tally(s.key, "offSeat", `${key} seat ${h.toFixed(2)} m, ${tub ? "water" : "surface"} ${top === null ? "none" : (top - g).toFixed(2)} m`);
    const body = topBetween(p.x, p.z, g + h + 1.1, g + (tub ? 0.9 : h + 0.16));
    if (body !== null) tally(s.key, "inBody", `${key} something ${(body - g - h).toFixed(2)} m above the seat`);
    for (const [what, list, r] of decor)
      for (const d of list)
        if (Math.hypot(d[0] - p.x, d[1] - p.z) < r + 0.3) tally(s.key, "decor", `${key} ${what} ${Math.hypot(d[0] - p.x, d[1] - p.z).toFixed(2)} m away`);
  }
ok(seats.length > 300 && taken > 600, `seats placed (${seats.length} seats, ${taken} of ${slots} slots sittable)`);
for (const [k, e] of [...families].sort()) {
  ok(e.offSeat === 0, `${k}: every one of ${e.taken} slots is on its seat${e.offSeat ? ` (${e.offSeat} off: ${e.ex.join("; ")})` : ""}`);
  ok(e.inBody === 0 && e.decor === 0, `${k}: nothing stands where its sitters sit${e.inBody + e.decor ? ` (${e.inBody + e.decor}: ${e.ex.join("; ")})` : ""}`);
}
const openYard = [...families].filter(([k]) => k.startsWith("open yard")).reduce((n, [, e]) => n + e.taken, 0);
ok(openYard > 500, `the open-area dressing offers its fire stools, picnic tables and swings as seats (${openYard} slots)`);
const hotTubs = families.get("open yard hotTubs");
ok(!!hotTubs && hotTubs.taken >= 4 && hotTubs.offSeat === 0, `the open-yard hot tubs have sittable, water-covered places (${hotTubs?.taken ?? 0})`);
ok(M.kindOf("y:hotTubs:oy:0:0") === "tub", "hot-tub seats get the NPC hot-tub schedule");
const exit = { x: 0, y: 0, z: 0 };
let tubExits = 0;
let tubExitsBlocked = 0;
for (const s of seats.filter((q) => q.key.startsWith("y:hotTubs:"))) {
  const p = M.slotAt(s, 0);
  if (!M.sittable(M.slotHeight(s, heightAt(p.x, p.z)))) continue;
  tubExits++;
  if (!M.standSpot(p.x, p.z, s.yaw, world, exit)) tubExitsBlocked++;
  if (/:oy\d/.test(s.key)) tubExitsBlocked++;
}
ok(tubExits > 0 && tubExitsBlocked === 0, `every hot-tub place has a stable id and a clear stand-up spot (${tubExits} checked)`);
const tori = families.get("tori");
ok(
  M.sittable(M.SEAT_H_MIN) && M.sittable(M.SEAT_H_MAX) && M.sittable(M.SEAT_H_MAX + 1e-9) && !M.sittable(M.SEAT_H_MAX + 0.01),
  "a seat exactly at the lowest or the highest height is offered",
);
const kota = seats.filter((s) => s.key.startsWith("xc:kota:"));
const kotaMiddle = kota.filter((s) => {
  const p = M.slotAt(s, 1);
  return M.slotsOf(s) === 3 && M.sittable(M.slotHeight(s, heightAt(p.x, p.z)));
});
ok(kota.length === 2 && kotaMiddle.length === 2, `both fire logs by the kota offer their middle place (${kotaMiddle.length} of ${kota.length})`);
const tk = families.get("tuikku");
if (M.TUIKKU_ENABLED)
  ok(!!tk && tk.taken >= tk.slots * 0.5, `Tuikkuu's terrace chairs and picnic benches offer at least half their places (${tk?.taken} of ${tk?.slots})`);
ok(!!tori && tori.taken >= tori.slots * 0.5, `the hotel square's planters keep at least half their rim as seats (${tori?.taken} of ${tori?.slots})`);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
