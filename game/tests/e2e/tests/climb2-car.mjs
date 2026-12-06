// (climb) climb2, part 2 of 3: a sim car moved by script (tick-exactly via window.__climb.glue.onTick) along an
// open lane. No steal / drive prompt on its roof; carried along on the moving roof; thrown off by braking and by a
// hard turn; knocked down on the parked roof you lie there and get up there; shoved off it you fall from the top.
import { check, finish, shot } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openClimb, findLane } from "../helpers/climb2.mjs";

const { browser, A, tp, rec, stopRec, pstate, prompt, setTick, putOn, wait, fast } = await openClimb();
const lane = await findLane(A);

// ---- 1/3/5. a sim car (state.drive.vehicles) moved by script along the lane
const car =
  lane &&
  (await A.evaluate((L) => {
    const d = window.__levi.state.drive,
      w = window.__levi.world;
    const q =
      d?.vehicles.find((v) => v.kind === "car" && v.id !== d.current && !v.flip) ??
      d?.vehicles.find((v) => v.kind !== "snowmobile" && v.id !== d.current && !v.flip);
    if (!q) return null;
    q.x = L.x;
    q.z = L.z;
    q.yaw = -Math.PI / 2;
    q.y = w.heightAt(L.x, L.z);
    q.vx = q.vz = q.speed = 0;
    window.__carQ = q;
    return { id: q.id, kind: q.kind };
  }, lane));
if (check(!!car, `a sim vehicle to ride (${car?.kind})`)) {
  // baseline: next to it on the ground, E offers it
  await tp(lane.x, lane.z + 2.2, Math.PI);
  await A.evaluate((L) => {
    const q = window.__carQ;
    q.x = L.x;
    q.z = L.z;
    q.yaw = -Math.PI / 2;
  }, lane);
  await wait(0.9);
  const pr0 = await prompt();
  const top = await A.evaluate(() => {
    const q = window.__carQ;
    return q.y + ({ car: 1.45, taxi: 1.5, van: 2.0, pickup: 1.85, police: 2.05, snowcat: 3.0 }[q.kind] ?? 1.45);
  });
  const id = await putOn(lane.x, lane.z, top);
  check(id === car.id, `put on the car roof: perched on it (${id})`);
  await wait(0.7);
  const pr1 = await prompt();
  console.log(`prompt beside ${JSON.stringify(pr0)} / on the roof ${JSON.stringify(pr1)}`);
  check(!/steal|drive|get in|break in/i.test(pr1), `on its roof E offers no steal / drive (${JSON.stringify(pr1)}; beside: ${JSON.stringify(pr0)})`);
  await shot(A, "ride_roof");
  // the rides are scripted on the sim step and timed in sim seconds: played at time scale 4 (the prompts above are read
  // at real time, as the prompt line settles over drawn frames)
  await fast(4);

  // ride: accelerate 0 -> 5 m/s over 2 s, cruise; the player goes along
  await A.evaluate(() => {
    window.__ride = { v: 0, t: 0, brake: false, turn: 0 };
  });
  await setTick(`const q = window.__carQ, R = window.__ride; R.t += dt;
    if (R.brake) R.v = 0; else R.v = Math.min(R.vmax ?? 5, R.v + 2.5 * dt);
    q.yaw += R.turn * dt; q.x += -Math.sin(q.yaw) * R.v * dt; q.z += -Math.cos(q.yaw) * R.v * dt;
    q.y = window.__levi.world.heightAt(q.x, q.z);`);
  const s0 = await pstate();
  const c0 = await A.evaluate(() => ({ x: window.__carQ.x, z: window.__carQ.z }));
  await rec();
  await wait(3);
  const s1 = await pstate();
  const c1 = await A.evaluate(() => ({ x: window.__carQ.x, z: window.__carQ.z }));
  const moved = Math.hypot(c1.x - c0.x, c1.z - c0.z),
    went = Math.hypot(s1.x - s0.x, s1.z - s0.z);
  console.log(`ride: car moved ${moved.toFixed(2)} player ${went.toFixed(2)} perch ${s1.perch} up ${s1.up.toFixed(2)}`);
  check(
    moved > 5 && Math.abs(moved - went) < 0.6 && s1.perch && s1.up > 1.2,
    `carried along on the moving roof (car ${moved.toFixed(1)} m, player ${went.toFixed(1)} m)`,
  );
  // slam the brakes
  await A.evaluate(() => {
    window.__ride.brake = true;
  });
  await wait(2.5);
  let r = await stopRec();
  let q = await pstate();
  console.log(`brake: thrown ${r.thrown} air ${r.air} crashed ${r.crashed} now up ${q.up.toFixed(2)} ${q.mode}`);
  check(r.thrown && q.up < 0.4 && !q.perch, `hard braking throws you off (thrown ${r.thrown}, crashed ${r.crashed}, up ${q.up.toFixed(2)})`);
  await setTick(null);
  await wait(4);

  // hard turn at speed
  await A.evaluate((L) => {
    const q = window.__carQ;
    q.x = L.x;
    q.z = L.z;
    q.yaw = -Math.PI / 2;
    window.__ride = { v: 0, t: 0, brake: false, turn: 0, vmax: 6 };
  }, lane);
  await putOn(lane.x, lane.z, top);
  await setTick(`const q = window.__carQ, R = window.__ride; R.t += dt;
    R.v = Math.min(R.vmax, R.v + 3 * dt); if (R.t > 2.2) R.turn = 2.2;
    q.yaw += R.turn * dt; q.x += -Math.sin(q.yaw) * R.v * dt; q.z += -Math.cos(q.yaw) * R.v * dt;
    q.y = window.__levi.world.heightAt(q.x, q.z);`);
  await rec();
  await wait(4);
  r = await stopRec();
  await setTick(null);
  q = await pstate();
  console.log(`turn: thrown ${r.thrown} crashed ${r.crashed} up ${q.up.toFixed(2)}`);
  check(r.thrown && !q.perch, `a hard turn at speed throws you off (thrown ${r.thrown})`);
  await wait(4);

  // 5. knocked down on the (parked) roof: lie there; shoved off it: a fall from the top
  await A.evaluate((L) => {
    const q = window.__carQ;
    q.x = L.x;
    q.z = L.z;
    q.yaw = -Math.PI / 2;
  }, lane);
  await putOn(lane.x, lane.z, top);
  await A.evaluate(() => {
    const p = window.__levi.state.player;
    p.mode = "crashed";
    p.crashT = 3.5;
    p.fall = null;
    p.vx = p.vz = 0;
  });
  await wait(0.9);
  q = await pstate();
  console.log(`down on the roof: ${q.mode} up ${q.up.toFixed(2)}`);
  check(q.mode === "crashed" && q.up > 1.2, `knocked down on the roof you lie up there (up ${q.up.toFixed(2)}), no snap to the ground`);
  await wait(6);
  q = await pstate();
  check(q.mode === "walk" && q.up > 1.2 && q.perch, `gets up on the roof (${q.mode}, up ${q.up.toFixed(2)})`);
  // the fall is sampled every 60 ms of wall time below: real time again
  await fast(1);
  await rec();
  await A.evaluate(() => {
    const p = window.__levi.state.player;
    p.mode = "crashed";
    p.crashT = 5;
    p.fall = null;
    p.vx = 0;
    p.vz = 7;
  });
  const ys = [];
  for (let i = 0; i < 8; i++) {
    ys.push((await pstate()).up.toFixed(2));
    await A.waitForTimeout(60);
  }
  await wait(0.8);
  r = await stopRec();
  q = await pstate();
  console.log(`shoved off: up over time ${ys} now ${q.mode} up ${q.up.toFixed(2)}`);
  check(q.mode === "crashed" && q.up < 0.3 && ys.some((y) => +y > 0.25 && +y < 1.95), `shoved off the roof while down: a fall from the top (heights ${ys})`);
}

errorsOk("A", A, false);
await finish(browser);
