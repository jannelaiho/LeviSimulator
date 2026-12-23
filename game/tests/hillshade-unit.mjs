import { bundle } from "./helpers/bundle.mjs";

const { HillShade } = await bundle(`export { HillShade } from "./src/maps/mapPaint.ts";`);

let bad = 0;
const ok = (good, what) => {
  console.log(`${good ? "PASS" : "FAIL"} ${what}`);
  if (!good) bad++;
};

const SIZE = 2048;
const N = 256;
const cell = SIZE / N;
let asked = 0;
const heightAt = (x, z) => {
  asked++;
  return 60 * Math.sin(x * 0.011) * Math.cos(z * 0.007) + x * 0.05;
};

const darkAt = (i, j) => {
  const h = (a, b) => Math.fround(heightAt(a * cell - SIZE / 2, b * cell - SIZE / 2));
  const gx = ((h(i + 1, j) - h(i, j)) / cell) * 3;
  const gz = ((h(i, j + 1) - h(i, j)) / cell) * 3;
  const lit = (gx * 0.6 + gz * 0.6 + 0.53) / Math.hypot(gx, 1, gz);
  return Math.round(Math.max(0, Math.min(0.42, (0.62 - lit) * 0.9)) * 255);
};

const hills = new HillShade(heightAt, SIZE);
let steps = 1;
let most = 0;
for (;;) {
  asked = 0;
  const done = hills.step();
  most = Math.max(most, asked);
  if (done) break;
  steps++;
}
ok(steps > 20 && most <= (N + 1) * 8, `the hills are worked out in ${steps} small steps`);

let off = 0;
let dark = 0;
for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
    if (Math.abs(hills.dark[j * N + i] - darkAt(i, j)) > 0) off++;
    if (hills.dark[j * N + i] > 0) dark++;
  }
ok(off === 0 && dark > N, `every point is as dark as its slope says (${dark} dark points)`);

const atOnce = new HillShade(heightAt, SIZE).finish();
ok(
  Buffer.compare(Buffer.from(atOnce.dark.buffer), Buffer.from(hills.dark.buffer)) === 0,
  "a map drawn before they are ready finishes them at once, with the same result",
);
asked = 0;
atOnce.finish();
ok(asked === 0, "and dusk does not work them out again");

process.exit(bad ? 1 : 0);
