// (ride) ride, part 1 of 4: riding a reindeer offline. E on a reindeer mounts it (the dice forced), it walks on /
// trots / gallops at sane speeds (below a snowmobile), turns slowly, the E prompt is "get off", the wire carries the
// mount code in vcol (walk mode), a buck that you lose throws you through the air into the normal fall and the
// reindeer goes back to its herd. Without RIDE_ENABLED (src/flags.ts) every part is skipped.
// (The parts of the old tests/ride.mjs: ride-basic, ride-smart, ride-ends, ride-herds; setup in helpers/ride.mjs.)
import { check, finish, until, shot, sleep, simWait } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openRide, findLake } from "../helpers/ride.mjs";
const { browser, page, ev } = await openRide({ counted: true });
const rd = () =>
  ev(() => {
    const L = window.__levi,
      p = L.state.player;
    return { mode: p.mode, x: p.x, z: p.z, speed: p.speed, ...L.ride.debug() };
  });

// a flat, open spot: the middle of a lake near the village (reindeer walk on lake ice)
const lake = await findLake(page);
check(!!lake, "an open lake to ride on");

// ---- mount: stand next to it, E (the mount roll forced to succeed)
await ev(() => {
  const R = window.__levi.npcs.rideDeer,
    d = R.deer.find((d) => d.active && d.scale >= 0.8 && !d.crash);
  window.__levi.commands.push({ type: "teleport", x: d.x + 1.6, z: d.z });
});
await until(page, () => !!window.__levi.npcs.rideDeer.mountable(window.__levi.state.player.x, window.__levi.state.player.z, 2.6), null, 5000);
await ev(() => {
  window.__rnd = Math.random;
  Math.random = () => 0.01;
});
await page.keyboard.press("KeyE");
await until(page, () => window.__levi.ride.riding, null, 3000);
await ev(() => {
  Math.random = window.__rnd;
});
let r = await rd();
check(r.riding && r.mode === "walk", `E mounts the reindeer (riding ${r.riding}, mode ${r.mode})`);
if (!r.riding) console.log("ended:", JSON.stringify(r.stats));
check(
  await ev(() => window.__levi.npcs.rideDeer.deer.some((d) => d.ridden && !d.active)),
  "the ridden reindeer is out of its herd (nobody can shoot / hit it twice)",
);
check((await ev(() => window.__levi.ride.debug().stats.mounts)) === 1, "one mount counted");
if (!r.riding) await finish(browser);
await ev((lk) => {
  const L = window.__levi,
    R = L.ride.ride,
    p = L.state.player;
  R.x = p.x = R.px = lk.x;
  R.z = p.z = R.pz = lk.z;
  R.yaw = p.yaw = 0;
}, lake);
await sleep(600);

// ---- trot, gallop, turn: held in sim seconds at the debug time scale 4 (__levi.timeScale: the same steps, faster)
await ev(() => window.__levi.timeScale(4));
await page.keyboard.down("KeyW");
await simWait(page, 3);
r = await rd();
check(r.riding && Math.abs(r.v - 4.5) < 0.3 && r.speed > 4, `W: a trot (${r.v?.toFixed(2)} m/s)`);
check(await ev(() => (window.__leviNet.mountBits?.() & 0xf00000) === 0x500000), "the wire carries the mount code (vcol, walk mode)");
await page.keyboard.down("ShiftLeft");
await simWait(page, 5);
r = await rd();
check(r.riding && r.v > 9 && r.v < 17, `Shift+W: a gallop, below a snowmobile (${r.v?.toFixed(2)} m/s)`);
await shot(page, "gallop");
await page.keyboard.up("ShiftLeft");
await simWait(page, 2);
const y0 = (await rd()).yaw;
await page.keyboard.down("KeyD");
await simWait(page, 2);
await page.keyboard.up("KeyD");
const y1 = (await rd()).yaw;
check(y1 < y0 - 1 && y1 > y0 - 4.5, `D turns right, slowly (${(y0 - y1).toFixed(2)} rad in 2 s)`);
await page.keyboard.up("KeyW");
await ev(() => window.__levi.timeScale(1));
await until(page, () => Math.abs(window.__levi.ride.debug().v ?? 9) < 0.1, null, 6000);

// ---- E means "get off" while mounted (lifts, doors, vehicles wait)
// (prompt2) standing controls fade from the desktop prompt after a few seconds: read the full line
check(
  await ev(() => ((document.body.innerText + (window.__leviPromptAll?.() ?? "")).match(/(Get|Jump) off the reindeer/) ?? [""])[0] !== ""),
  "the E prompt says get off",
);

// ---- a buck you lose: thrown through the air, the normal fall, back on your feet; the reindeer back in its herd
await ev(() => window.__levi.ride.forceBuck());
await ev(() => {
  window.__rnd = Math.random;
  Math.random = () => 0.995;
});
const thrown = await until(page, () => window.__levi.state.player.mode === "crashed", null, 4000);
await ev(() => {
  Math.random = window.__rnd;
});
check(thrown, "bucked off: the rider falls (mode crashed)");
const air = await ev(() => {
  const L = window.__levi,
    p = L.state.player;
  return p.y - L.world.heightAt(p.x, p.z);
});
check(air > 0.3, `thrown from the saddle height (${air.toFixed(2)} m up a moment later)`);
check(await until(page, () => window.__levi.state.player.mode === "walk", null, 20000), "gets up again");
check(await ev(() => !window.__levi.ride.riding && !window.__levi.npcs.rideDeer.deer.some((d) => d.ridden)), "the reindeer is back in its herd");

errorsOk("ride", page, true); // the old ride's one console-error check (the other parts guard it with a FAIL-only line)
await finish(browser);
