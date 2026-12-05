// (sled) The sled hill east of Lastenmaa (src/sledhill). Offline: take a toboggan from the rack (E), sit at the top
// of a lane (E), push off (W): it runs through the speed trap at a sane speed and stops in the run-out, the run-out
// distance is measured, you stand up with the sled. Heels in (S) is slower and shorter. A snow tube spins and is on
// the wire (vcol SLED_TAG 0x600000). A head-on fence hit spills you (crash tumble) and the sled slides on empty.
// Riding into someone standing in the lane takes you both down. A sled on a ski piste: warned, then fined.
// A race against a kid and a kid along on the back. The hill's NPCs keep flowing for a minute of game time with no
// jam in the run-out. Online: two players on tubes bump into each other (each sees the other's sled), and a
// toboggan crash between two players.
// Without SLEDHILL_ENABLED (src/sledhill/flag.ts) the test is skipped.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, skip, until, shot, watchErrors, checkNoErrors, boot, sleep } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await page.routeWebSocket(/.*/, (ws) => ws.close()); // offline
await boot(page);
const ev = (fn, a) => page.evaluate(fn, a);
if (!(await ev(() => !!window.__levi.sled))) await skip(browser, "SLEDHILL_ENABLED is off");

// hill frame (src/sledhill/site.ts): s down the hill from the top centre, u across (+ east)
const HILL = () => {
  const T = { x: -876, z: -1345 }, dl = Math.hypot(3, -93), D = { x: 3 / dl, z: -93 / dl }, R = { x: -D.z, z: D.x };
  window.__hill = (s, u) => ({ x: T.x + D.x * s + R.x * u, z: T.z + D.z * s + R.z * u });
  window.__YD = Math.atan2(-D.x, -D.z);
};
await ev(HILL);
const sd = () => ev(() => { const L = window.__levi, p = L.state.player; return { mode: p.mode, speed: p.speed, ...L.sled.debug() }; });
const tp = (s, u) => ev(([s, u]) => { const p = window.__hill(s, u); window.__levi.commands.push({ type: "teleport", x: p.x, z: p.z }); }, [s, u]);
const prompt = () => ev(() => document.body.innerText);
const pushOff = async () => { await page.keyboard.down("KeyW"); await sleep(350); await page.keyboard.up("KeyW"); };
const rideOut = async () => { const ok = await until(page, () => !window.__levi.sled.riding, null, 12000); if (!ok) console.log("still riding:", JSON.stringify(await sd())); return ok; };
await ev(() => { const s = window.__levi.state; s.time = 12 * 60; s.stats.intox = 0; });
// the measured runs need an empty hill (people in the run-out get run over: that is the pile-up check further down)
const emptyHill = (on) => ev((on) => { const n = window.__levi.sled.npc; window.__maxN ??= n.maxN; n.maxN = on ? window.__maxN : 0; if (!on) { for (const s of n.list) if (s.st !== "passenger") s.on = false; n.loose.length = 0; } }, on);
const upright = () => until(page, () => window.__levi.state.player.mode === "walk" || window.__levi.state.player.mode === "ski", null, 15000);
await emptyHill(false);

// ---- the rack: E takes a toboggan
await tp(-8, -7.4);
check(await until(page, () => /Take a toboggan/.test(document.body.innerText), null, 8000), "at the rack the E prompt offers a toboggan");
await page.keyboard.press("KeyE");
await until(page, () => !!window.__levi.sled.carry, null, 3000);
let d = await sd();
check(d.carrying === "toboggan" && d.mode === "walk", `E takes a toboggan (carrying ${d.carrying})`);
check(await ev(() => { const v = window.__leviNet.sledBits?.() ?? 0; return (v & 0xf00000) === 0x600000 && (v & 2) === 2; }), "the wire carries the sled (vcol 0x600000, carried bit)");

// ---- sit at the top of the family lane, push off, through the trap, stop in the run-out
await tp(1.5, -3.5);
await until(page, () => /Sit on the toboggan/.test(document.body.innerText), null, 5000);
await page.keyboard.press("KeyE");
await until(page, () => window.__levi.sled.riding, null, 3000);
await sleep(800);
d = await sd();
check(d.riding && d.speed < 0.1, `E sits down at the gate, heels in (speed ${d.speed.toFixed(2)})`);
await pushOff();
await until(page, () => window.__levi.sled.debug().s > 40, null, 15000);
await shot(page, "toboggan_run");
await rideOut();
d = await sd();
const tob = { kmh: d.lastKmh, dist: d.lastDist };
check(d.lastKmh > 33 && d.lastKmh < 56, `toboggan through the speed trap: ${d.lastKmh.toFixed(1)} km/h`);
check(d.lastDist > 15 && d.lastDist < 50, `toboggan run-out: ${d.lastDist.toFixed(1)} m`);
check(d.mode === "walk" && d.carrying === "toboggan", "stopped: you stand up with the sled");
console.log("toboggan", JSON.stringify(tob));

// ---- heels in all the way down: slower, shorter
await upright();
await ev(() => window.__levi.sled.start(0, 0));
await pushOff();
await page.keyboard.down("KeyS");
await rideOut();
await page.keyboard.up("KeyS");
d = await sd();
check(d.lastKmh < tob.kmh - 10, `S (heels in) is slower: ${d.lastKmh.toFixed(1)} km/h vs ${tob.kmh.toFixed(1)}`);

// ---- snow tube: spins (Space), on the wire with its spin
await ev(() => window.__levi.sled.start(1, 0));
await pushOff();
await sleep(1200);
await page.keyboard.down("Space");
await sleep(250);
await page.keyboard.up("Space");
await sleep(100);
const spin = await ev(() => { const r = window.__levi.sled.ride; return { rate: r?.sled.spinRate ?? 0, wire: window.__leviNet.sledBits?.() ?? 0 }; });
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
  const L = window.__levi, r = L.sled.ride, p = L.state.player, a = window.__hill(60, 3.6);
  const yaw = window.__YD - 1.2; // 70 deg to the right of straight down: into the east fence
  r.hold = false;
  p.x = r.sled.x = a.x; p.z = r.sled.z = a.z;
  p.vx = r.sled.vx = -Math.sin(yaw) * 12; p.vz = r.sled.vz = -Math.cos(yaw) * 12;
  r.sled.heading = p.yaw = yaw;
});
check(await until(page, () => window.__levi.state.player.mode === "crashed", null, 3000), "head-on into the fence at speed: you spill (the crash tumble)");
d = await sd();
check(d.spills > sp0 && !d.riding, `spill counted (${d.lastSpill})`);
check((await ev(() => window.__levi.sled.npc.loose.length)) > loose0, "the empty sled is left loose (it slides on by itself)");
await shot(page, "spill");
check(await until(page, () => window.__levi.state.player.mode === "walk", null, 15000), "you get up after the spill");

// ---- pile-up: a sledder standing in the lane
await emptyHill(true);
await until(page, () => window.__levi.sled.npc.list.some((q) => q.on && !q.fight && q.st !== "ride"), null, 20000);
await ev(() => window.__levi.sled.start(0, 0));
const victim = await ev(() => {
  const n = window.__levi.sled.npc, s = n.list.find((q) => q.on && !q.fight && q.st !== "ride" && q.st !== "passenger");
  if (!s) return false;
  const a = window.__hill(34, -3.5);
  s.st = "sit"; s.t = -30; s.x = a.x; s.z = a.z; s.y = window.__levi.world.heightAt(a.x, a.z);
  window.__victim = s;
  return true;
});
check(victim, "a sledder sits in the family lane");
await pushOff();
const piled = await until(page, () => window.__levi.state.player.mode === "crashed" || !window.__levi.sled.riding, null, 15000);
const vic = await ev(() => ({ down: !!window.__victim.fight, mode: window.__levi.state.player.mode }));
check(piled && vic.down && vic.mode === "crashed", `pile-up: the sitter is knocked over (${vic.down}) and so are you (${vic.mode})`);
await shot(page, "pileup");
await until(page, () => window.__levi.state.player.mode === "walk", null, 15000);

// ---- a sled on a ski piste: skiers object, the patrol warns, then fines
const piste = await ev(() => {
  const L = window.__levi, p = L.state.player;
  for (const ps of L.world.features.pistes) {
    if (ps.type !== "downhill" || ps.area || ps.points.length < 4) continue;
    for (let i = 1; i < ps.points.length - 2; i++) {
      const [x, z] = ps.points[i], n = L.world.normalAt(x, z, new L.camera.position.constructor());
      if (n.y < 0.96 && n.y > 0.9 && L.world.pisteAt(x, z) && Math.hypot(x - p.x, z - p.z) < 3000) return { x, z };
    }
  }
  return null;
});
check(!!piste, "a downhill piste to sled on");
if (piste) {
  await ev((pt) => window.__levi.commands.push({ type: "teleport", x: pt.x, z: pt.z }), piste);
  await sleep(1500);
  await ev(() => { const L = window.__levi; L.sled.give(1); L.sled.sitDown(); L.sled.ride && (L.sled.ride.hold = false); });
  console.log("on the piste:", JSON.stringify(await ev(() => { const L = window.__levi, p = L.state.player; return { mode: p.mode, riding: L.sled.riding, piste: p.pisteId, x: p.x, z: p.z }; })));
  await pushOff();
  const warned = await until(page, () => window.__levi.sled.stats.warns > 0, null, 15000);
  check(warned, `on a piste: the ski patrol warns you (speed ${(await sd()).speed.toFixed(1)} m/s)`);
  const money = await ev(() => window.__levi.state.stats.money);
  await ev(() => { const L = window.__levi; L.sled.pisteT = 30; L.state.cooldown.patrol = 0; L.state.player.vx += 3; });
  const fined = await until(page, () => window.__levi.sled.stats.fines > 0 || !window.__levi.sled.riding, null, 5000);
  d = await sd();
  check(d.fines > 0 && (await ev(() => window.__levi.state.stats.money)) < money, `then fines you (fines ${d.fines})`);
  await shot(page, "piste");
  await ev(() => { const L = window.__levi; L.sled.ride = null; L.state.player.mode = "walk"; L.state.player.butt = false; L.state.player.vx = L.state.player.vz = 0; });
}

// ---- a kid along on the back, then a race against a kid
await tp(1.5, -3.5);
await sleep(1500);
await ev(() => window.__levi.sled.start(0, 0));
await sleep(500);
await ev(() => {
  const n = window.__levi.sled.npc, s = n.list.find((q) => q.on && q.kid && !q.fight && (q.st === "walk" || q.st === "queue" || q.st === "gate")) ?? n.list.find((q) => q.on && !q.fight && q.st !== "ride");
  const a = window.__hill(-1, -2.5);
  if (s) { s.kid = true; s.race = null; s.st = "queue"; s.t = 0; s.x = a.x; s.z = a.z; }
});
check(await until(page, () => /Take .* along/.test(document.body.innerText), null, 5000), "Q offers to take a kid along");
await page.keyboard.press("KeyQ");
check(await until(page, () => !!window.__levi.sled.ride?.passenger, null, 3000), "Q: a kid sits behind you");
await shot(page, "two_up");
await pushOff();
await rideOut();
d = await sd();
check(d.passengers === 1, `two-up ride done (trap ${d.lastKmh.toFixed(1)} km/h, spills ${d.spills})`);
check(await ev(() => !window.__levi.sled.npc.list.some((s) => s.st === "passenger")), "the kid gets off at the end");

await ev(() => window.__levi.sled.start(0, 0));
await sleep(400);
await ev(() => { for (const s of window.__levi.sled.npc.list) if (s.st === "queue" || s.st === "walk") { const a = window.__hill(-30, -40); s.x = a.x; s.z = a.z; } }); // no hitch-hikers in the way
check(await until(page, () => /Race a kid/.test(document.body.innerText), null, 5000), "at the gate Q offers a race");
await page.keyboard.press("KeyQ");
check(await until(page, () => window.__levi.sled.debug().race, null, 3000), "the race is on: a kid at the other gate");
await until(page, () => !window.__levi.sled.ride?.hold, null, 6000); // 3, 2, 1, GO
await pushOff();
await until(page, () => !window.__levi.sled.debug().race, null, 45000);
d = await sd();
check(/wins|win!|first down|draw|nobody/i.test(d.raceResult), `race result: ${d.raceResult}`);
await until(page, () => !window.__levi.sled.riding, null, 30000);

// ---- the hill's NPCs flow for a while (1 real s = 1 game minute): runs, spills, no jam in the run-out
await ev(() => { const L = window.__levi; L.state.time = 11 * 60; L.sled.npc.stats.jamT = 0; });
await tp(700, 700); // away and back: the camera cut fills the hill (as on arrival). (freeze) 400, 400 was only 530 m
await until(page, () => !window.__levi.sled.npc.list.some((s) => s.on) || null, null, 8000); // from the hill (it empties beyond 650 m)
await sleep(500);
await tp(112, -14);
const n0 = await ev(() => ({ ...window.__levi.sled.npc.stats }));
let maxJam = 0, maxLoose = 0;
for (let i = 0; i < 18; i++) {
  await sleep(5000);
  const st = await ev(() => ({ jam: window.__levi.sled.npc.stats.jamT, loose: window.__levi.sled.npc.loose.length }));
  maxJam = Math.max(maxJam, st.jam);
  maxLoose = Math.max(maxLoose, st.loose);
}
const n1 = await ev(() => window.__levi.sled.debug().npc);
console.log("npc flow", JSON.stringify(n1));
check(n1.runs - n0.runs >= 4 && n1.trap - n0.trap >= 4, `NPC sledders keep riding (${n1.runs - n0.runs} runs, ${n1.trap - n0.trap} through the trap in 90 game minutes)`);
check(maxJam < 12, `no jam in the run-out (longest crowd ${maxJam.toFixed(1)} s)`);
check(maxLoose < 12, `loose sleds get picked up (max ${maxLoose})`);
await shot(page, "npc_flow");
// the rest of the world still runs: NPC skiers, lift riders, traffic
let npcs = await ev(() => window.__levi.npcs.stats());
check(npcs.skiers > 0 && npcs.vehicles > 0, `around the hill: NPC skiers ${npcs.skiers}, vehicles ${npcs.vehicles}`);
await ev(() => { const L = window.__levi, lf = L.world.features.lifts.find((l) => l.type === "chair_lift" || l.type === "gondola") ?? L.world.features.lifts[0], a = lf.points[0], b = lf.points[lf.points.length - 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / d, uz = (b[1] - a[1]) / d;
  L.commands.push({ type: "teleport", x: a[0] - ux * 25 + uz * 15, z: a[1] - uz * 25 - ux * 15 });
  window.__liftYaw = Math.atan2(-ux, -uz);
});
await sleep(2500);
await ev(() => { const L = window.__levi; L.state.player.yaw = L.rig.yaw = window.__liftYaw; });
check(await until(page, () => { const s = window.__levi.npcs.stats(); return s.liftRiders + s.liftQueue > 0; }, null, 20000), "the lifts still carry NPCs");
checkNoErrors("offline", page);
await page.close();

// ---- online: two players on the hill
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const p = watchErrors(await ctx.newPage());
  await boot(p, { online: true });
  await p.evaluate(HILL);
  return p;
}
const [A, B] = await Promise.all([player(), player()]);
check((await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)))).every(Boolean), "A and B see each other");
// B sits on a tube in the run-out (still); A comes down the same lane on a tube and bounces off B
await B.evaluate(() => { const L = window.__levi; L.sled.start(1, 0); const r = L.sled.ride, p = L.state.player, a = window.__hill(100, -3.5); r.hold = false; p.x = r.sled.x = a.x; p.z = r.sled.z = a.z; });
await A.evaluate(() => { const a = window.__hill(100, -3.5); window.__levi.commands.push({ type: "teleport", x: a.x, z: a.z - 20 }); });
check(await until(A, () => { const r = [...window.__leviNet.remotes.map.values()][0]; return !!r?.cur && r.cur.mode === "ski" && ((r.cur.vcol & 0xf00000) === 0x600000); }, null, 15000), "A sees B sitting on a sled (ski mode, sled code)");
check(await until(A, () => window.__levi.sled.debug().remotes >= 1, null, 5000), "A draws B's sled");
await A.evaluate(() => {
  const L = window.__levi; L.sled.start(1, 0);
  const r = L.sled.ride, p = L.state.player, a = window.__hill(86, -3.5), b = window.__hill(87, -3.5);
  r.hold = false; p.x = r.sled.x = a.x; p.z = r.sled.z = a.z; p.vx = r.sled.vx = (b.x - a.x) * 8; p.vz = r.sled.vz = (b.z - a.z) * 8;
});
const bumped = await until(A, () => window.__levi.sled.stats.remoteBounces > 0 || window.__levi.state.player.mode === "crashed", null, 15000);
const ab = await A.evaluate(() => ({ b: window.__levi.sled.stats.remoteBounces, mode: window.__levi.state.player.mode }));
check(bumped, `A's tube runs into B's tube: bounce (${ab.b}) or pile-up (${ab.mode})`);
await shot(A, "mp_tubes");
// B's side: hit by A (bounced on B's own client, or both crashed through HIT_SKI)
const bSide = await until(B, () => window.__levi.sled.stats.remoteBounces > 0 || window.__levi.state.player.mode === "crashed" || Math.hypot(window.__levi.state.player.vx, window.__levi.state.player.vz) > 0.5, null, 8000);
check(bSide, "B feels the bump too");
checkNoErrors("A", A);
checkNoErrors("B", B);
await finish(browser);
