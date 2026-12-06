// (ride) ride, part 2 of 4: the smart animal. Galloping into a venue wall (forced, the old dumb animal) throws the
// rider; at a trot, steered straight at the wall, the smart one stops / swerves and nobody is thrown; village
// gallop throws per minute before / after (scripted, seeded) and a trot that never throws.
import { check, finish, until, shot, simWait } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openRide, findLake, goTo } from "../helpers/ride.mjs";
import { need } from "../helpers/part.mjs";
const { browser, page, ev } = await openRide();
// the old script came here from its lake ride: start at the lake, so the nearest venue is the same one
const lake = await findLake(page);
need(!!lake && (await goTo(page, lake.x, lake.z)), "at the lake (where the old script started this section)");

// ---- riding into something solid at a gallop (forced: Shift held, the old dumb animal) throws you
const venueRun = (smart, v0) =>
  ev(
    ({ smart, v0 }) => {
      const L = window.__levi,
        w = L.world,
        p = L.state.player;
      const v = w.features.venues.slice().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      const R = L.npcs.rideDeer,
        d = R.deer.find((d) => d.active && d.scale >= 0.8 && !d.crash);
      const c = d && L.ride.find(d.x, d.z);
      if (!c || !v) return null;
      L.ride.mount(L.state, c, false);
      L.ride.smart = smart;
      const yaw = Math.atan2(-(v.x - p.x), -(v.z - p.z));
      const sx = v.x + Math.sin(yaw) * 45,
        sz = v.z + Math.cos(yaw) * 45;
      const r = L.ride.ride;
      r.x = p.x = sx;
      r.z = p.z = sz;
      r.yaw = p.yaw = yaw;
      r.v = v0;
      r.stam = 1;
      r.px = sx;
      r.pz = sz;
      return { v: v.name };
    },
    { smart, v0 },
  );
// the runs play out at the debug time scale 4 (__levi.timeScale: whole extra frames, the ride takes the same steps)
const fast = (k) => ev((k) => window.__levi.timeScale(k), k);
let slam = await venueRun(false, 11);
if (slam) {
  await fast(4);
  await page.keyboard.down("KeyW");
  await page.keyboard.down("ShiftLeft");
  const hit = await until(page, () => window.__levi.ride.debug().stats.slams > 0 || !window.__levi.ride.riding, null, 12000);
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.up("KeyW");
  const st = await ev(() => window.__levi.ride.debug().stats);
  check(hit && st.slams + st.throws >= 2, `galloping into ${slam.v} (forced): stopped, rider thrown (slams ${st.slams})`);
  await until(page, () => window.__levi.state.player.mode === "walk", null, 20000);
  await fast(1);
} else console.log("(no venue / reindeer for the slam case)");
// ---- the smart animal at a trot, rider steering straight at the wall: stops / swerves, nobody thrown
slam = await venueRun(true, 4.5);
if (slam) {
  const t0 = await ev(() => window.__levi.ride.stats.throws);
  await fast(4);
  await page.keyboard.down("KeyW");
  await simWait(page, 14);
  await page.keyboard.up("KeyW");
  await fast(1);
  const st = await ev(() => window.__levi.ride.debug());
  check(st.riding && st.stats.throws === t0, `trotting at ${slam.v}: no throw (stops ${st.stats.stops}, swerving ${st.stats.swerves.toFixed(1)} s)`);
  await shot(page, "smart-stop");
  await ev(() => window.__levi.ride.end(0, "test"));
}
await ev(() => {
  window.__levi.ride.smart = true;
});

// ---- village galloping, scripted: a rider steering at random spots round the square (seeded), throws per minute
// before (smart off) and after; dryRun counts a slam and stops the animal instead of throwing (same route both ways)
const bench = (o) =>
  ev((o) => {
    const L = window.__levi,
      R = L.ride,
      s = L.state,
      w = L.world;
    const [sx, sz] = w.stats.square;
    let a = o.seed >>> 0;
    const rnd = () => (a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296;
    const old = Math.random;
    Math.random = rnd;
    const V = new L.camera.position.constructor();
    const free = (x, z) => !w.collide(V.set(x, 0, z), 1.5);
    const target = () => {
      for (let i = 0; i < 50; i++) {
        const ang = rnd() * 6.283,
          d = 25 + rnd() * 110,
          x = sx + Math.cos(ang) * d,
          z = sz + Math.sin(ang) * d;
        if (free(x, z)) return { x, z };
      }
      return { x: sx, z: sz };
    };
    const d = L.npcs.rideDeer.deer.find((d) => d.active && d.scale >= 0.8 && !d.crash && !d.ridden);
    const c = d && R.find(d.x, d.z);
    if (!c) {
      Math.random = old;
      return null;
    }
    R.calm = true;
    R.smart = o.smart;
    R.dryRun = true;
    R.mount(s, c, false);
    const r = R.ride,
      p = s.player;
    const st0 = { ...R.stats };
    const start = target();
    r.x = p.x = start.x;
    r.z = p.z = start.z;
    r.px = r.x;
    r.pz = r.z;
    let tg = target(),
      tT = 0,
      dist = 0,
      stuck = 0,
      still = 0,
      unstick = 0,
      reached = 0;
    // thrown (a slam) or stuck for 4 s: the rider gets back on somewhere else and carries on
    const restart = () => {
      const q = target();
      r.x = p.x = r.px = q.x;
      r.z = p.z = r.pz = q.z;
      r.v = 0;
      r.yawRate = 0;
      r.hop = -1;
      tg = target();
      tT = 0;
      still = 0;
    };
    const N = Math.round(o.secs * 60);
    for (let i = 0; i < N && R.ride; i++) {
      const want = Math.atan2(-(tg.x - r.x), -(tg.z - r.z));
      const da = Math.atan2(Math.sin(want - r.yaw), Math.cos(want - r.yaw));
      R.inp.fwd = 1;
      R.inp.gallop = o.gallop;
      R.inp.turn = Math.max(-1, Math.min(1, -da * 1.5));
      if (o.gallop) r.stam = 1;
      const x0 = r.x,
        z0 = r.z,
        sl = R.stats.slams;
      R.tick(s, 1 / 60);
      const m = Math.hypot(r.x - x0, r.z - z0);
      dist += m;
      still = m < 0.5 / 60 ? still + 1 / 60 : 0;
      if (m < 0.5 / 60) stuck += 1 / 60;
      tT += 1 / 60;
      if (R.stats.slams > sl) restart();
      else if (still > 4) {
        unstick++;
        restart();
      }
      if (Math.hypot(tg.x - r.x, tg.z - r.z) < 8) {
        reached++;
        tg = target();
        tT = 0;
      } else if (tT > 40) {
        tg = target();
        tT = 0;
      }
    }
    const out = {
      min: o.secs / 60,
      slams: R.stats.slams - st0.slams,
      stops: R.stats.stops - st0.stops,
      swerveS: +(R.stats.swerves - st0.swerves).toFixed(1),
      hops: R.stats.hops - st0.hops,
      dist: Math.round(dist),
      stuckS: Math.round(stuck),
      unstick,
      reached,
      riding: R.riding,
    };
    R.dryRun = false;
    R.smart = true;
    if (R.ride) R.end(0, "bench");
    Math.random = old;
    return out;
  }, o);
const B = {};
for (const [k, o] of [
  ["gallop_before", { smart: false, gallop: true }],
  ["gallop_after", { smart: true, gallop: true }],
  ["trot_before", { smart: false, gallop: false }],
  ["trot_after", { smart: true, gallop: false }],
]) {
  B[k] = await bench({ ...o, secs: 600, seed: 12345 });
  if (B[k]) B[k].perMin = +(B[k].slams / B[k].min).toFixed(2);
}
console.log("village bench (10 min each):", JSON.stringify(B));
if (B.gallop_before && B.gallop_after)
  check(B.gallop_after.perMin < B.gallop_before.perMin * 0.5, `village gallop: throws/min ${B.gallop_before.perMin} -> ${B.gallop_after.perMin}`);
if (B.trot_after)
  check(B.trot_after.slams === 0, `village trot: no throws (${B.trot_after.slams}), still gets about (${B.trot_after.dist} m, stuck ${B.trot_after.stuckS} s)`);

errorsOk("ride", page, false);
await finish(browser);
