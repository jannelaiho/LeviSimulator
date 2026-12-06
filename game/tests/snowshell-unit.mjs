// Node unit checks for the snow on a snowed-in car (src/drive/snowShell.ts): it covers the body it was built from,
// stays within a car's footprint, is the same for every caller, and stays within its triangle budget per tier.
//   node tests/snowshell-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/drive/snowShell.ts"; export { gridTop } from "./src/sim/climbShape.ts"; export { vehicleShape, N_CAR_STYLES, carVariant } from "./src/drive/vehicleLook.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { snowShell, snowFoot, snowLook, gridTop, SNOW_LOOKS, vehicleShape, N_CAR_STYLES } = M;

let failed = 0;
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
  if (!ok) failed++;
}

function yAt(poly, z) {
  let best = -1;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [z0, y0] = poly[j],
      [z1, y1] = poly[i];
    if ((z0 <= z && z <= z1) || (z1 <= z && z <= z0)) best = Math.max(best, z1 === z0 ? Math.max(y0, y1) : y0 + ((z - z0) / (z1 - z0)) * (y1 - y0));
  }
  return best;
}

const kinds = [...Array.from({ length: N_CAR_STYLES }, (_, i) => ["car", i]), ["taxi", 1], ["van", 1], ["pickup", 1]];
let worstFull = 0,
  worstLow = 0;
for (const [kind, variant] of kinds) {
  const body = vehicleShape(kind, variant).body;
  const name = `${kind} ${variant}`;
  let covered = true,
    finite = true,
    inside = true,
    maxY = 0,
    minCover = Infinity;
  for (let look = 0; look < SNOW_LOOKS; look++) {
    for (const low of [false, true]) {
      const sh = snowShell(kind, variant, look, low);
      const pos = sh.geo.getAttribute("position");
      const tris = sh.geo.index.count / 3;
      if (low) worstLow = Math.max(worstLow, tris);
      else worstFull = Math.max(worstFull, tris);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        if (!Number.isFinite(x + y + z)) finite = false;
        maxY = Math.max(maxY, y);
        // within a parking bay: no wider than the car plus its drifts, no longer than the car plus a metre
        if (Math.abs(x) > body.W / 2 + 0.7 || Math.abs(z) > body.L / 2 + 1.0) inside = false;
        // the roof-centre line lies over the body: never below its top
        if (Math.abs(x) < 1e-6 && y > 0) {
          const t = Math.max(yAt(body.top, z), yAt(body.cabin, z));
          if (t > 0) minCover = Math.min(minCover, y - t);
        }
      }
      if (sh.top < body.roof[2] + 0.12) covered = false;
    }
  }
  check(finite, `${name}: every vertex is a finite number`);
  check(
    covered && minCover >= 0.04,
    `${name}: the cap lies over the body along its whole length (at least ${minCover.toFixed(2)} m; top ${maxY.toFixed(2)} m, roof ${body.roof[2]} m)`,
  );
  check(inside, `${name}: the snow stays within the car's footprint plus its drifts`);
}
check(worstFull <= 800, `full graphics: at most 800 snow triangles per car (${worstFull})`);
check(worstLow <= 260, `low graphics: at most 260 snow triangles per car (${worstLow})`);

const a = snowShell("car", 3, 7, false),
  b = snowShell("car", 3, 7, false);
check(a === b, "the same style and look share one shell");
check(
  snowLook("#c9ccd1") === snowLook("#C9CCD1") && snowLook("#c9ccd1") >= 0 && snowLook("#c9ccd1") < SNOW_LOOKS,
  "the look follows the paint, whatever its case",
);
const looks = new Set(["#ececec", "#f2f2ee", "#e4e6e8", "#c9ccd1", "#b0b4ba", "#9a9ea4", "#6b7176", "#4a4f55", "#17181b"].map(snowLook));
check(looks.size >= 5, `different paints give different looks (${looks.size} of 9)`);

const ids = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8].map((id) => snowLook("#c9ccd1", id)));
check(ids.size >= 5 && snowLook("#c9ccd1", 12) === snowLook("#17181b", 12), `cars of one paint on different props differ (${ids.size} of 9)`);
// what you stand on: the collision box and its heights against the drawn snow, for every style, on every tier
/** the highest drawn snow straight above shell (x, z), or -Infinity off it */
function drawnAt(geo, x, z) {
  const p = geo.getAttribute("position"),
    ix = geo.index;
  let best = -Infinity;
  for (let t = 0; t < ix.count; t += 3) {
    const a = ix.getX(t),
      b = ix.getX(t + 1),
      c = ix.getX(t + 2);
    const ax = p.getX(a),
      az = p.getZ(a),
      bx = p.getX(b),
      bz = p.getZ(b),
      cx = p.getX(c),
      cz = p.getZ(c);
    const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(den) < 1e-12) continue;
    const wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den,
      wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den,
      wc = 1 - wa - wb;
    if (wa < 0 || wb < 0 || wc < 0) continue;
    best = Math.max(best, wa * p.getY(a) + wb * p.getY(b) + wc * p.getY(c));
  }
  return best;
}
let samples = 0,
  close = 0,
  worstIn = 0,
  reach = 0,
  sameTiers = true,
  bonnetToRoof = Infinity;
for (const [kind, variant] of kinds)
  for (const look of [0, 9, 21]) {
    // snowFoot takes no graphics tier: with nothing cached, then with both tiers' shells cached, it gives the same
    const f = snowFoot(kind, variant, look);
    const drawn = snowShell(kind, variant, look, false).geo;
    snowShell(kind, variant, look, true);
    const g = snowFoot(kind, variant, look);
    if (g.hw !== f.hw || g.hd !== f.hd || g.zc !== f.zc || g.top !== f.top || g.grid.h.some((h, k) => h !== f.grid.h[k])) sameTiers = false;
    reach = Math.max(reach, Math.abs(f.zc) + f.hd);
    // a fixed lattice over the box; box-local (lx, lz) is shell (-lx, zc - lz), the prop being turned half a turn
    for (let i = 0; i <= 20; i++)
      for (let j = 0; j <= 40; j++) {
        const lx = (-1 + i / 10) * f.hw * 0.999,
          lz = (-1 + j / 20) * f.hd * 0.999;
        const d = Math.max(0.5, drawnAt(drawn, -lx, f.zc - lz));
        const e = Math.abs(gridTop(f.grid, lx, lz) - d);
        if (Math.min(f.hw - Math.abs(lx), f.hd - Math.abs(lz)) < 0.25) continue;
        samples++;
        if (e <= 0.15) close++;
        worstIn = Math.max(worstIn, e);
      }
    // along the middle, bonnet or boot up to the roof (the ends are faces you climb): no 20 cm stride higher than a step
    let prev = gridTop(f.grid, 0, -f.hd + 0.25),
      steepest = 0;
    for (let lz = -f.hd + 0.45; lz <= f.hd - 0.25; lz += 0.2) {
      const t = gridTop(f.grid, 0, lz);
      steepest = Math.max(steepest, Math.abs(t - prev));
      prev = t;
    }
    bonnetToRoof = Math.min(bonnetToRoof, 0.45 - steepest);
  }
check(sameTiers, "the collision box and standing heights take no graphics tier and do not change with the shells already built");
check(reach <= 2.45 + 1e-6, `the collision box stays within 2.45 m of the bay's centre (${reach.toFixed(2)} m)`);
check(
  close >= samples * 0.995 && worstIn <= 0.25,
  `standing heights within 0.15 m of the drawn snow away from the box's edges (${close} of ${samples}, worst ${worstIn.toFixed(2)} m)`,
);
check(bonnetToRoof > 0, `from bonnet or boot to roof the snow rises less than a step per 20 cm (margin ${bonnetToRoof.toFixed(2)} m)`);
// the end banks: within the bay, down to the ground by its end, and how steep their faces get
const REACH = 2.45;
/**
 * Styles whose bumpers end within 0.25 m of the bay's end (1.6 to 25 cm of room for a bank up to 1.9 m high): their
 * faces are steep, though never much steeper than one even slope down that room. Every other style (the short hatch,
 * car 0, with 0.43 m) keeps its faces under FACE_MAX.
 */
const SHORT_ROOM = new Set(["car 1", "car 2", "car 3", "car 4", "car 5", "car 6", "car 7", "taxi 1", "van 1", "pickup 1"]);
const FACE_MAX = 4; // rise per run: 76 degrees
const EVEN_MAX = 1.6;
let outOfBay = [],
  faceSteep = [],
  longSeen = new Set(),
  floating = [],
  buried = [],
  details = 0;
const worstFace = {};
let worstRatio = 0;
for (const [kind, variant] of kinds) {
  const body = vehicleShape(kind, variant).body;
  const zs = body.top.map((p) => p[0]);
  const zf = Math.min(...zs),
    zr = Math.max(...zs);
  const name = `${kind} ${variant}`;
  const reachF = Math.max(REACH, -zf + 0.05),
    reachR = Math.max(REACH, zr + 0.05);
  for (let look = 0; look < SNOW_LOOKS; look++)
    for (const low of [false, true]) {
      const sh = snowShell(kind, variant, look, low);
      const pos = sh.geo.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const z = pos.getZ(i);
        if (z > reachR + 1e-6 || z < -reachF - 1e-6) outOfBay.push(`${name}/${look}${low ? "L" : ""} ${z.toFixed(3)}`);
      }
      if (low) continue;
      // the end faces, down the middle from the bumper out to where the snow meets the ground: never much steeper than
      // one even slope from the snow over the bumper to the ground at the end of the bay
      let steepest = 0,
        ratio = 0;
      for (const [z0, dir, reach] of [
        [zr, 1, reachR],
        [zf, -1, reachF],
      ]) {
        const h0 = drawnAt(sh.geo, 0, z0);
        const even = h0 / (reach - Math.abs(z0));
        let prev = h0,
          face = 0;
        for (let d = 0.01; d < 1.2; d += 0.01) {
          const y = drawnAt(sh.geo, 0, z0 + dir * d);
          if (!(y > 0) || !(prev > 0)) break;
          face = Math.max(face, (prev - y) / 0.01);
          prev = y;
        }
        steepest = Math.max(steepest, face);
        ratio = Math.max(ratio, face / even);
      }
      worstFace[name] = Math.max(worstFace[name] ?? 0, steepest);
      worstRatio = Math.max(worstRatio, ratio);
      if (SHORT_ROOM.has(name)) longSeen.add(name);
      else if (steepest > FACE_MAX) faceSteep.push(`${name}/${look} ${steepest.toFixed(1)}`);
      // every bit sticking out comes out of the snow (or sits on it), and some of it shows
      for (const dt of sh.details) {
        details++;
        const [x, y, z] = dt.root;
        const surf = drawnAt(sh.geo, x, z);
        const inside = y <= surf + 0.02;
        const onIt = !dt.onSurface || Math.abs(surf - y) <= 0.02;
        if (!inside || !onIt) floating.push(`${name}/${look} ${dt.name} root ${y.toFixed(3)} snow ${surf.toFixed(3)}`);
        const [tx, ty, tz] = dt.tip;
        if (!(ty > drawnAt(sh.geo, tx, tz) + 0.01)) buried.push(`${name}/${look} ${dt.name}`);
      }
    }
}
console.log(
  `INFO worst face / even slope ${worstRatio.toFixed(2)}; steepest end face per style: ${Object.entries(worstFace)
    .map(([k, v]) => `${k} ${v.toFixed(1)}`)
    .join(", ")}`,
);
check(outOfBay.length === 0, `the drawn snow stays within 2.45 m of the bay's centre, or 5 cm past a longer body's bumper ${outOfBay.slice(0, 3).join(", ")}`);
check(
  faceSteep.length === 0,
  `end faces rise no more than ${FACE_MAX} per run, except the ${longSeen.size} styles with little room listed in this test ${faceSteep.slice(0, 4).join(", ")}`,
);
check(worstRatio <= EVEN_MAX, `no end face is more than ${EVEN_MAX} times as steep as an even slope to the end of the bay (${worstRatio.toFixed(2)})`);
check(details > 1000 && floating.length === 0, `every detail comes out of the snow or sits on it within 2 cm (${details}) ${floating.slice(0, 4).join("; ")}`);
check(buried.length === 0, `every detail shows above the snow ${buried.slice(0, 4).join("; ")}`);

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
