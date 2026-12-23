import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { HillShade } from "./src/render/next/terrainShadeMath.ts"; export { sunAltAz, sunOn } from "./src/season/solar.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { HillShade, sunAltAz, sunOn } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const n = 201,
  size = 2000;
const h = new Float32Array(n * n);
for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = Math.abs(r - 100) <= 4 ? 200 : 0;
const res = 100;
const at = (map, x, z) => map[Math.floor((z + size / 2) / (size / res)) * res + Math.floor((x + size / 2) / (size / res))];
const sun = (elev) => ({ id: 1, dx: 0, dy: Math.sin(elev), dz: Math.cos(elev), pen: 0.012 }); // sun to the south (+z)
const exact = (job) => new HillShade(h, n, size, res).map(job);

const low = exact(sun(0.2));
ok(at(low, 0, -300) === 0, "the ground north of the ridge lies in its shadow under a low southern sun");
ok(at(low, 0, 300) === 255, "the ground south of the ridge, facing the sun, is lit");
ok(at(low, 0, -900) === 0, "the shadow reaches far: 200 m under an 11.5 degree sun shades about 990 m behind the ridge");
const high = exact(sun(0.8));
ok(at(high, 0, -300) === 255 && at(high, 0, -100) === 0, "a higher sun shortens the shadow to about 195 m");
let soft = 0;
for (let z = -1000; z < 0; z += 20) {
  const v = at(low, 0, z);
  if (v > 0 && v < 255) soft++;
}
ok(soft >= 1, `the shadow's edge is soft (${soft} texels between dark and lit)`);
const below = exact({ ...sun(0.2), dy: -0.1 });
ok(
  below.every((v) => v === 0),
  "a light below the horizon lights nothing",
);

const day = sunOn(2026, 2, 10, 0);
const pos = { alt: 0, az: 0 };
const sunAfterNoon = (hours) => {
  sunAltAz(67.805, day.maxElev, hours, pos);
  const y = Math.tan(Math.max(pos.alt, 0.035)),
    l = Math.hypot(1, y);
  return { id: 1, dx: -Math.sin(pos.az) / l, dy: y / l, dz: Math.cos(pos.az) / l, pen: 0.012 };
};
const gap = (one, other) => {
  let sum = 0;
  for (let i = 0; i < one.length; i++) sum += Math.abs(one[i] - other[i]);
  return sum / one.length;
};
const GAME_HOURS_A_SECOND = 0.5 / 60;
const TURN_S = 1.8;
const hills = new HillShade(h, n, size, res);
let jobs = 0,
  worst = 0;
for (let t = -3; t < 3; t += TURN_S * GAME_HOURS_A_SECOND) {
  const job = sunAfterNoon(t);
  const map = hills.map(job);
  if (jobs++ % 10 === 0) worst = Math.max(worst, gap(map, exact(job)));
}
const everyS = 6 / GAME_HOURS_A_SECOND / hills.searches;
ok(everyS > 7, `through six sunny hours the land is searched once in ${everyS.toFixed(1)} s (${hills.searches} searches for ${jobs} maps)`);
ok(worst < 1, `every map between two searches is the one a fresh search gives (mean gap ${worst.toFixed(2)} of 255 at worst)`);

for (const [name, hours] of [
  ["forward", 2.5],
  ["back", -2.5],
]) {
  const before = hills.searches;
  ok(gap(hills.map(sunAfterNoon(hours)), exact(sunAfterNoon(hours))) === 0, `the first map after a jump ${name} in time is exact`);
  ok(hills.searches === before + 1, `a jump ${name} costs one search`);
}
let backwards = 0;
for (let t = -2.5; t > -3; t -= TURN_S * GAME_HOURS_A_SECOND) backwards = Math.max(backwards, gap(hills.map(sunAfterNoon(t)), exact(sunAfterNoon(t))));
ok(backwards < 1, `a sun going back is followed as well (mean gap ${backwards.toFixed(2)})`);

const around = new HillShade(h, n, size, res);
let seam = 0;
for (let az = Math.PI - 0.05; az < Math.PI + 0.05; az += 0.004) {
  const job = { id: 1, dx: Math.cos(az), dy: 0.2, dz: Math.sin(az), pen: 0.012 };
  seam = Math.max(seam, gap(around.map(job), exact(job)));
}
ok(seam < 2 && around.searches === 7, `the turn from 180 to -180 degrees is no jump (${around.searches} searches, mean gap ${seam.toFixed(2)})`);

const knoll = Float32Array.from(h, (v, i) => (Math.floor(i / n) >= 30 && Math.floor(i / n) <= 32 && i % n >= 197 ? 150 : v * 2));
const atEdge = new HillShade(knoll, n, size, res);
const alongEdge = (turn) => ({ id: 1, dx: Math.sin(turn), dy: Math.tan(0.085), dz: Math.cos(turn), pen: 0.012 });
atEdge.map(alongEdge(0));
const edge = atEdge.map(alongEdge(0.00875));
ok(at(edge, 990, -690) === 0, "on a knoll beside the map's edge a shadow stays while the next direction searched sees only the drop below");

const bumpy = Float32Array.from(h, (_, i) => 60 * Math.sin((i % n) / 9) * Math.cos(Math.floor(i / n) / 7) + 25 * Math.sin(i / 3));
const heightAt = (x, z) => {
  const ix = Math.floor(x),
    iz = Math.floor(z);
  const row = (r) => bumpy[r * n + ix] * (1 - x + ix) + bumpy[r * n + ix + 1] * (x - ix);
  return row(iz) * (1 - z + iz) + row(iz + 1) * (z - iz);
};
const slowly = (job) => {
  const cell = size / (n - 1),
    flat = Math.hypot(job.dx, job.dz);
  return Uint8Array.from({ length: res * res }, (_, i) => {
    const x = ((i % res) + 0.5) * (size / res),
      z = (Math.floor(i / res) + 0.5) * (size / res);
    const eye = heightAt(x / cell, z / cell) + 2;
    let land = -Infinity;
    for (let t = 6; t < size * 1.5; t += Math.min(t * 0.06, 4 * cell)) {
      const gx = (x + (job.dx / flat) * t) / cell,
        gz = (z + (job.dz / flat) * t) / cell;
      if (gx < 0 || gz < 0 || gx >= n - 1 || gz >= n - 1) break;
      land = Math.max(land, Math.atan((heightAt(gx, gz) - eye) / t));
    }
    const share = Math.min(1, Math.max(0, (Math.atan(job.dy / flat) - land + job.pen) / (2 * job.pen)));
    return Math.round(255 * share * share * (3 - 2 * share));
  });
};
const slanting = { id: 1, dx: 0.6, dy: 0.12, dz: -0.8, pen: 0.03 };
const quick = new HillShade(bumpy, n, size, res).map(slanting);
const slow = slowly(slanting);
const off = quick.reduce((most, v, i) => Math.max(most, Math.abs(v - slow[i])), 0);
const dark = slow.filter((v) => v < 128).length / slow.length;
ok(
  off <= 1 && dark > 0.1 && dark < 0.9,
  `on rough land the search finds what a plain one without shortcuts does (${Math.round(dark * 100)}% in shadow, largest gap ${off})`,
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
