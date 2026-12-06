// Node unit checks for the snow on a snowed-in car (src/drive/snowShell.ts): it covers the body it was built from,
// stays within a car's footprint, is the same for every caller, and stays within its triangle budget per tier.
//   node tests/snowshell-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/drive/snowShell.ts"; export { vehicleShape, N_CAR_STYLES, carVariant } from "./src/drive/vehicleLook.ts";`,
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
const { snowShell, snowLook, SNOW_LOOKS, vehicleShape, N_CAR_STYLES } = M;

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
let maxHw = 0,
  maxHd = 0;
for (let v = 0; v < 24; v++) {
  const s = snowShell("car", v, 0, false);
  maxHw = Math.max(maxHw, s.hw);
  maxHd = Math.max(maxHd, s.hd);
}
console.log(`INFO widest snow ${maxHw.toFixed(2)} m half, longest ${maxHd.toFixed(2)} m half`);

let drawnReach = 0;
for (const [kind, variant] of kinds)
  for (let look = 0; look < SNOW_LOOKS; look++)
    for (const low of [false, true]) {
      const pos = snowShell(kind, variant, look, low).geo.getAttribute("position");
      for (let i = 0; i < pos.count; i++) drawnReach = Math.max(drawnReach, Math.abs(pos.getZ(i)));
    }
check(drawnReach <= 2.45 + 1e-6, `the drawn snow stays within 2.45 m of the bay's centre, front and back (${drawnReach.toFixed(2)} m)`);

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
