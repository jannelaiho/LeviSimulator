// The debug time scale (__levi.timeScale, src/main.ts), offline: at k = 1 the sim keeps real time; at k = 4 it runs
// (extra frames of the same length, never a longer step). Per-frame code runs k times as often too: a paddock reindeer
import { chromium } from "playwright";
import { GPU_ARGS, SOFTWARE, check, finish, watchErrors, boot, sleep, needRealTime } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 960, height: 540 } }));
await page.routeWebSocket(/.*/, (ws) => ws.close());
await boot(page);
// a busy machine (another browser test beside this one) makes the step rate meaningless: skip, as clock does
await needRealTime(browser, [page], "the time scale");

/** sim steps per wall second at time scale k, over `ms` */
const rate = async (k, ms) => {
  await page.evaluate((k) => window.__levi.timeScale(k), k);
  await sleep(500);
  const a = await page.evaluate(() => [window.__levi.simClock.ticks, performance.now()]);
  await sleep(ms);
  const b = await page.evaluate(() => [window.__levi.simClock.ticks, performance.now()]);
  return (b[0] - a[0]) / ((b[1] - a[1]) / 1000);
};

// 60 steps a second is real time. Where the browser draws in software a slow frame costs steps (a frame never covers
// more than 0.1 s), so there the lower bound is only "clearly running, not paused or crawling"
const REAL_MIN = SOFTWARE ? 10 : 45;
// scale 4 runs four steps per frame; a software frame is so slow that the step cap per frame (0.1 s) bounds the gain
const FAST_MIN = SOFTWARE ? 1.4 : 2.5;
const N = 150;
const fall = (k) =>
  page.evaluate(
    ({ k, N }) =>
      new Promise((done) => {
        const L = window.__levi;
        L.timeScale(k);
        let n = 0;
        const probe = (s) => {
          const p = s.player;
          if (n === 0) {
            p.mode = "walk";
            p.fall = null;
            p.perch = null;
            p.x = 700;
            p.z = 700;
            p.y = L.world.heightAt(700, 700) + 60;
            p.vx = 3;
            p.vz = -2;
            p.vy = 0;
            p.grounded = false;
            p.yaw = 0.5;
            s.rng = 4242;
          }
          if (n++ === N) {
            const P = L.simClock.probes;
            P.splice(P.indexOf(probe), 1);
            done({ x: p.x, y: p.y, z: p.z, vy: p.vy, grounded: p.grounded });
          }
        };
        L.simClock.probes.push(probe);
      }),
    { k, N },
  );

/**
 * A paddock reindeer let out 110 m east of the paddock, facing away, walks home on frame time (tours walkHome): set at
 * one sim step, read `W` steps later. Frames and steps do not line up exactly, and the frame lengths differ from run
 * to run, so this matches within a tolerance rather than exactly.
 */
const W = 480;
const walk = (k) =>
  page.evaluate(
    ({ k, W }) =>
      new Promise((done) => {
        const L = window.__levi,
          t = L.tours;
        if (!t?.herd.length) return done(null);
        L.timeScale(k);
        const pd = t.sites.reindeer.paddock,
          d = t.herd[0];
        let n = 0;
        const probe = () => {
          if (n === 0) {
            d.ridden = false;
            d.out = true;
            d.x = pd.x + 110;
            d.z = pd.z;
            d.yaw = -Math.PI / 2;
            d.v = 0;
          }
          if (n++ === W) {
            const P = L.simClock.probes;
            P.splice(P.indexOf(probe), 1);
            done({ x: d.x - pd.x, z: d.z - pd.z, moved: Math.hypot(d.x - pd.x - 110, d.z - pd.z) });
          }
        };
        L.simClock.probes.push(probe);
      }),
    { k, W },
  );
const NEAR = 0.3;

const r1 = await rate(1, 3000);
const r4 = await rate(4, 3000);
console.log(`sim steps a wall second: k=1 ${r1.toFixed(1)}, k=4 ${r4.toFixed(1)}`);
check(r1 > REAL_MIN && r1 < 66, `time scale 1: the sim keeps real time (${r1.toFixed(1)} steps a second, 60 is real time)`);
check(r4 > FAST_MIN * r1, `time scale 4: the sim runs several times as fast (${(r4 / r1).toFixed(2)} x)`);

const a = await fall(1);
const b = await fall(4);
const c = await fall(1);
console.log("fall k=1", JSON.stringify(a), "k=4", JSON.stringify(b), "k=1 again", JSON.stringify(c));
const same = (p, q) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6 && Math.abs(p.z - q.z) < 1e-6 && p.vy === q.vy;
check(same(a, c), "the fall is repeatable at time scale 1");
check(same(a, b), `the same fall at time scale 4 ends at the same place and speed (${(b.y - a.y).toExponential(1)} m apart in height)`);

const w1 = await walk(1);
const w4 = await walk(4);
const w1b = await walk(1);
console.log("reindeer walk k=1", JSON.stringify(w1), "k=4", JSON.stringify(w4), "k=1 again", JSON.stringify(w1b));
if (check(!!w1 && !!w4 && !!w1b, "a paddock reindeer to let out")) {
  const gap = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  check(w1.moved > 10, `the reindeer walks home on frame time (${w1.moved.toFixed(1)} m in ${W / 60} s)`);
  check(
    gap(w1, w4) < NEAR,
    `the same walk at time scale 4 ends at the same place (${gap(w1, w4).toFixed(3)} m apart, k=1 twice: ${gap(w1, w1b).toFixed(3)} m)`,
  );
}

const rb = await rate(1, 2000);
console.log(`sim steps a wall second back at k=1: ${rb.toFixed(1)}`);
check(rb > REAL_MIN && rb < 66, `back at time scale 1 the sim keeps real time again (${rb.toFixed(1)} steps a second)`);
await finish(browser);
