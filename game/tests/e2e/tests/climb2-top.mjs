// (climb) climb2, part 3 of 3: a tour-bus-sized top through the extras path (ride it, the bus swinging round
// throws you off), a bonnet slide across a parked car, and a snowy pitched roof (sober you creep, drunk you go off).
import { check, finish, untilSim } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openClimb, findLane } from "../helpers/climb2.mjs";

const { browser, A, tp, rec, stopRec, pstate, setTick, putOn, wait, fast } = await openClimb();
// every wait below is in sim seconds and played at time scale 4 (the sim takes the same steps, only faster)
await fast(4);
// nothing to land on around the lane: thrown onto a parked car beside it (1.3 m up) you land on your feet
const lane = await findLane(A, 9);

// ---- 1. a bus-sized top through the extras path (src/player/climb.ts feeds the tour bus the same way)
if (lane) {
  await A.evaluate((L) => {
    window.__bus = { x: L.x, z: L.z + 0.5, yaw: -Math.PI / 2, v: 0, turn: 0, t: 0, g: window.__levi.world.heightAt(L.x, L.z) };
  }, lane);
  await setTick(`const b = window.__bus, X = window.__climb.extra; b.t += dt;
    if (b.go) { b.v = Math.min(4, b.v + 2 * dt); if (b.t > 3) b.turn = 3; }
    b.yaw += b.turn * dt; b.x += -Math.sin(b.yaw) * b.v * dt; b.z += -Math.cos(b.yaw) * b.v * dt;
    const e = (X.list[X.n] ??= {}); X.n++;
    Object.assign(e, { id: 777777, x: b.x, z: b.z, c: Math.cos(b.yaw), s: Math.sin(b.yaw), hw: 1.25, hd: 5.5, circle: false, base: b.g, h: 3.25, ck: 4, slick: 0.1, cop: false });`);
  await wait(0.2);
  const id = await putOn(lane.x, lane.z + 0.5, (await A.evaluate(() => window.__bus.g)) + 3.25);
  check(id === 777777, `on the bus top (${id})`);
  await A.evaluate(() => {
    window.__bus.go = true;
    window.__bus.t = 0;
  });
  await rec();
  await wait(2.5);
  const { mid, b1 } = await A.evaluate(() => {
    const p = window.__levi.state.player;
    return {
      b1: { ...window.__bus },
      mid: { x: p.x, z: p.z, up: p.y - window.__levi.world.heightAt(p.x, p.z), perch: !!p.perch && p.perch.air === undefined },
    };
  }); // one frame
  console.log(`bus: perch ${mid.perch} up ${mid.up.toFixed(2)} off-centre ${Math.hypot(mid.x - b1.x, mid.z - b1.z).toFixed(2)}`);
  check(mid.perch && mid.up > 2.8 && Math.hypot(mid.x - b1.x, mid.z - b1.z) < 1.5, "riding on the bus top");
  // wait for the landing on the game state, for up to 6 s of sim time: on a busy machine the sim ran slower than the
  // clock and a wall-clock wait ended with the player still in the air ("crashed false, up 0.78"). The recorder runs on every
  // sim step, so it sees the crash start; a landing on the feet counts only once it has lasted half a second.
  await untilSim(
    A,
    () => {
      const r = window.__crec;
      return r.thrown && (r.crashed || r.settled >= 30);
    },
    null,
    6,
  );
  const r = await stopRec();
  const q = await pstate();
  const down = r.crashed || q.mode === "crashed";
  console.log(`bus turn: thrown ${r.thrown} crashed ${r.crashed} up ${q.up.toFixed(2)} ${q.mode} perch ${q.pid}`);
  check(r.thrown && down, `the bus swinging round throws you off; from 3 m you go down (thrown ${r.thrown}, crashed ${down})`);
  await setTick(null);
  await wait(6);
} else check(false, "an open lane near the spawn for the bus top (lane search)"); // the old script skipped the bus case silently here

// ---- 1. bonnet slide: run at a parked car's side at the bonnet, Shift + W
const pcar = await A.evaluate(() => {
  const p = window.__levi.state.player,
    w = window.__levi.world;
  const free = (x, z) => {
    const q = { x, y: 0, z };
    return !w.collide(q, 0.45) && Math.hypot(q.x - x, q.z - z) < 1e-3;
  };
  const out = [];
  for (let dx = -400; dx <= 400; dx += 40)
    for (let dz = -400; dz <= 400; dz += 40)
      for (const sh of window.__climb.shapes(p.x + dx, p.z + dz, 30))
        if (sh.ck === 1 && sh.id === -1) {
          const nx = sh.c,
            nz = -sh.s,
            fx = sh.s,
            fz = sh.c;
          for (const e of [-1, 1]) {
            const bx = sh.x + fx * e * sh.hd * 0.7,
              bz = sh.z + fz * e * sh.hd * 0.7;
            let ok = true;
            for (const t of [2, 3, 4, 5, 6]) if (!free(bx + nx * (sh.hw + t), bz + nz * (sh.hw + t))) ok = false;
            for (const t of [0.8, 1.6]) if (!free(bx - nx * (sh.hw + t), bz - nz * (sh.hw + t))) ok = false;
            if (ok) {
              out.push({ x: bx, z: bz, nx, nz, hw: sh.hw, dist: Math.hypot(bx - p.x, bz - p.z) });
              break;
            }
          }
        }
  out.sort((a, b) => a.dist - b.dist);
  return out.slice(0, 3);
});
let slid = false;
for (const c of pcar) {
  await tp(c.x + c.nx * (c.hw + 5.5), c.z + c.nz * (c.hw + 5.5), Math.atan2(c.nx, c.nz));
  await wait(0.8);
  await rec();
  await A.keyboard.down("ShiftLeft");
  await A.keyboard.down("KeyW");
  await wait(1.3);
  await A.keyboard.up("KeyW");
  await A.keyboard.up("ShiftLeft");
  await wait(0.8);
  const r = await stopRec();
  const p = await pstate();
  const side = (p.x - c.x) * c.nx + (p.z - c.z) * c.nz;
  console.log(`bonnet @${c.x.toFixed(1)},${c.z.toFixed(1)}: acts ${r.kinds} side ${side.toFixed(2)} crashed ${r.crashed}`);
  if (r.kinds.includes(0) && side < 0) {
    slid = true;
    check(!r.crashed && p.mode === "walk", "bonnet slide lands on the feet");
    break;
  }
}
check(slid, `running at a parked car's bonnet slides across it (${pcar.length} candidates)`);

// ---- 1. a snowy pitched roof: sober you creep, drunk you go off it
const roof = await A.evaluate(() => {
  const p = window.__levi.state.player,
    w = window.__levi.world;
  for (let r = 0; r <= 400; r += 30)
    for (let a = 0; a < 6.28; a += 0.4)
      for (const sh of window.__climb.shapes(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 25)) {
        if (sh.ck !== 6 || !sh.poly || (sh.pitch ?? 0) < 0.45 || (sh.slick ?? 0) < 0.5 || sh.rise < 1.2) continue;
        const P = sh.poly,
          eave = sh.base + sh.h - w.heightAt(P[0], P[1]);
        if (eave > 4.5) continue;
        for (let i = 0; i + 3 < P.length; i += 2) {
          const ax = P[i],
            az = P[i + 1],
            bx = P[i + 2],
            bz = P[i + 3],
            l = Math.hypot(bx - ax, bz - az);
          if (l < 5) continue;
          const mx = (ax + bx) / 2,
            mz = (az + bz) / 2;
          for (const sg of [1, -1]) {
            const nx = (sg * (bz - az)) / l,
              nz = (-sg * (bx - ax)) / l; // inward candidate
            const x = mx + nx * 1.6,
              z = mz + nz * 1.6;
            const q = { x: mx - nx * 2, y: 0, z: mz - nz * 2 };
            if (window.__climb.shapes(x, z, 0.1).some((o) => o.ck === 6 && o.x === sh.x && o.z === sh.z) && !w.collide(q, 0.4))
              return { x, z, y: sh.base + sh.h + 1.6 * sh.pitch, nx, nz, eave };
          }
        }
      }
  return null;
});
if (check(!!roof, "a low snowy pitched roof to stand on")) {
  // the drunk slide is the sim's random slip kicks (a chance of dt × (intox − 0.3) × slick: about one every 3.3 s at intox 80 on this roof)
  // on top of a steady creep: in a fixed 4 s window no kick came in about one run in three (e^-1.2), and the drunk stayed put.
  // The drunk watch now runs until they are off the roof, for at most 16 s, and the sober creep is scaled to the same
  // time; the sim's random stream is seeded first.
  const runRoof = async (intox, maxMs, untilOff) => {
    // stand on the roof sober, then drink: drunk from the start, the slide off could begin before the 50 ms poll
    // in putOn saw the perch (on a busy machine it did: "stood on the pitched roof" failed while the drunk slid off)
    await A.evaluate(() => {
      window.__levi.state.stats.intox = 0;
    });
    const id = await putOn(roof.x, roof.z, roof.y);
    await A.evaluate((v) => {
      const s = window.__levi.state;
      s.stats.intox = v;
      s.rng = 12345;
    }, intox);
    await rec();
    const t0 = await pstate();
    const tk0 = await A.evaluate(() => window.__levi.simClock.ticks);
    for (let i = 0; i < maxMs / 500; i++) {
      await A.evaluate((v) => {
        window.__levi.state.stats.intox = v;
      }, intox);
      await wait(0.5);
      if (untilOff && !(await pstate()).perch) break;
    }
    const secs = await A.evaluate((tk0) => (window.__levi.simClock.ticks - tk0) * window.__levi.simClock.dt, tk0);
    const r = await stopRec();
    const t1 = await pstate();
    const out = -((t1.x - t0.x) * roof.nx + (t1.z - t0.z) * roof.nz);
    return { id, out, secs, off: !t1.perch, crashed: r.crashed, up: t1.up };
  };
  const sober = await runRoof(0, 4000, false);
  await wait(5);
  const drunk = await runRoof(80, 16000, true); // under the blackout (85)
  console.log(`roof (eave ${roof.eave.toFixed(1)} m): sober ${JSON.stringify(sober)} drunk ${JSON.stringify(drunk)}`);
  check(sober.id !== null && drunk.id !== null, "stood on the pitched roof");
  // the sober creep over the drunk's time
  const soberSame = (sober.out / sober.secs) * drunk.secs;
  check(
    drunk.off || drunk.out > soberSame + 0.3,
    `drunk on the snowy slope you slide off (drunk out ${drunk.out.toFixed(2)} in ${drunk.secs.toFixed(1)} s, off ${drunk.off}; sober out ${sober.out.toFixed(2)} in ${sober.secs.toFixed(1)} s)`,
  );
  await A.evaluate(() => {
    window.__levi.state.stats.intox = 0;
  });
}

errorsOk("A", A, false);
await finish(browser);
