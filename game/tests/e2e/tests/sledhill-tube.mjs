// (sled) sledhill, part 2 of 5: a snow tube spins (Space) and is on the wire with its spin; a head-on fence hit spills
// you and the sled slides on empty; riding into a sledder sitting in the lane takes you both down; a sled on a ski
// piste: the patrol warns, then fines.
// (The parts of the old tests/sledhill.mjs: sledhill-run, sledhill-tube, sledhill-kids, sledhill-flow, sledhill-mp;
// shared setup in helpers/sledhill.mjs. Without SLEDHILL_ENABLED every part is skipped.)
import { check, finish, until, shot, sleep, simWait } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openSled } from "../helpers/sledhill.mjs";
const { browser, page, ev, sd, pushOff, rideOut, emptyHill, fast } = await openSled();
let d;

// ---- snow tube: spins (Space), on the wire with its spin
await ev(() => window.__levi.sled.start(1, 0));
await pushOff();
await simWait(page, 1.2);
await page.keyboard.down("Space");
await simWait(page, 0.25);
await page.keyboard.up("Space");
await simWait(page, 0.1);
const spin = await ev(() => {
  const r = window.__levi.sled.ride;
  return { rate: r?.sled.spinRate ?? 0, wire: window.__leviNet.sledBits?.() ?? 0 };
});
check(Math.abs(spin.rate) > 2, `Space spins the tube (${spin.rate.toFixed(2)} rad/s)`);
check((spin.wire & 0xf00000) === 0x600000 && (spin.wire & 1) === 1 && ((spin.wire >> 8) & 63) !== 0, "the wire carries the tube and its spin");
await shot(page, "tube_run");
await rideOut();
d = await sd();
check(d.lastKmh > 25 && d.lastKmh < 50, `tube through the speed trap: ${d.lastKmh.toFixed(1)} km/h, run-out ${d.lastDist.toFixed(1)} m`);

// ---- a spill: head-on into the fence at speed; the sled slides on empty
await ev(() => window.__levi.sled.start(0, 1));
await sleep(300);
const loose0 = await ev(() => window.__levi.sled.npc.loose.length);
const sp0 = (await sd()).spills;
await ev(() => {
  const L = window.__levi,
    r = L.sled.ride,
    p = L.state.player,
    a = window.__hill(60, 3.6);
  const yaw = window.__YD - 1.2; // 70 deg to the right of straight down: into the east fence
  r.hold = false;
  p.x = r.sled.x = a.x;
  p.z = r.sled.z = a.z;
  p.vx = r.sled.vx = -Math.sin(yaw) * 12;
  p.vz = r.sled.vz = -Math.cos(yaw) * 12;
  r.sled.heading = p.yaw = yaw;
});
check(await until(page, () => window.__levi.state.player.mode === "crashed", null, 3000), "head-on into the fence at speed: you spill (the crash tumble)");
d = await sd();
check(d.spills > sp0 && !d.riding, `spill counted (${d.lastSpill})`);
check((await ev(() => window.__levi.sled.npc.loose.length)) > loose0, "the empty sled is left loose (it slides on by itself)");
await shot(page, "spill");
await fast(4);
check(await until(page, () => window.__levi.state.player.mode === "walk", null, 15000), "you get up after the spill");
await fast(1);

// ---- pile-up: a sledder standing in the lane
await emptyHill(true);
await until(page, () => window.__levi.sled.npc.list.some((q) => q.on && !q.fight && q.st !== "ride"), null, 20000);
await ev(() => window.__levi.sled.start(0, 0));
const victim = await ev(() => {
  const n = window.__levi.sled.npc,
    s = n.list.find((q) => q.on && !q.fight && q.st !== "ride" && q.st !== "passenger");
  if (!s) return false;
  const a = window.__hill(34, -3.5);
  s.st = "sit";
  s.t = -30;
  s.x = a.x;
  s.z = a.z;
  s.y = window.__levi.world.heightAt(a.x, a.z);
  window.__victim = s;
  return true;
});
check(victim, "a sledder sits in the family lane");
await pushOff();
await fast(4);
const piled = await until(page, () => window.__levi.state.player.mode === "crashed" || !window.__levi.sled.riding, null, 15000);
await fast(1);
const vic = await ev(() => ({ down: !!window.__victim.fight, mode: window.__levi.state.player.mode }));
check(piled && vic.down && vic.mode === "crashed", `pile-up: the sitter is knocked over (${vic.down}) and so are you (${vic.mode})`);
await shot(page, "pileup");
await fast(4);
await until(page, () => window.__levi.state.player.mode === "walk", null, 15000);
await fast(1);

// ---- a sled on a ski piste: skiers object, the patrol warns, then fines
const piste = await ev(() => {
  const L = window.__levi,
    p = L.state.player;
  for (const ps of L.world.features.pistes) {
    if (ps.type !== "downhill" || ps.area || ps.points.length < 4) continue;
    for (let i = 1; i < ps.points.length - 2; i++) {
      const [x, z] = ps.points[i],
        n = L.world.normalAt(x, z, new L.camera.position.constructor());
      if (n.y < 0.96 && n.y > 0.9 && L.world.pisteAt(x, z) && Math.hypot(x - p.x, z - p.z) < 3000) return { x, z };
    }
  }
  return null;
});
check(!!piste, "a downhill piste to sled on");
if (piste) {
  await ev((pt) => window.__levi.commands.push({ type: "teleport", x: pt.x, z: pt.z }), piste);
  await sleep(1500);
  await ev(() => {
    const L = window.__levi;
    L.sled.give(1);
    L.sled.sitDown();
    L.sled.ride && (L.sled.ride.hold = false);
  });
  console.log(
    "on the piste:",
    JSON.stringify(
      await ev(() => {
        const L = window.__levi,
          p = L.state.player;
        return { mode: p.mode, riding: L.sled.riding, piste: p.pisteId, x: p.x, z: p.z };
      }),
    ),
  );
  await pushOff();
  await fast(4);
  const warned = await until(page, () => window.__levi.sled.stats.warns > 0, null, 15000);
  await fast(1);
  check(warned, `on a piste: the ski patrol warns you (speed ${(await sd()).speed.toFixed(1)} m/s)`);
  const money = await ev(() => window.__levi.state.stats.money);
  await ev(() => {
    const L = window.__levi;
    L.sled.pisteT = 30;
    L.state.cooldown.patrol = 0;
    L.state.player.vx += 3;
  });
  await until(page, () => window.__levi.sled.stats.fines > 0 || !window.__levi.sled.riding, null, 5000);
  d = await sd();
  check(d.fines > 0 && (await ev(() => window.__levi.state.stats.money)) < money, `then fines you (fines ${d.fines})`);
  await shot(page, "piste");
  await ev(() => {
    const L = window.__levi;
    L.sled.ride = null;
    L.state.player.mode = "walk";
    L.state.player.butt = false;
    L.state.player.vx = L.state.player.vz = 0;
  });
}

errorsOk("offline", page, false);
await finish(browser);
