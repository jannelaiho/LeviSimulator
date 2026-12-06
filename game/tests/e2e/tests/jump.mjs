// The charged jump (src/sim/jumpCharge.ts): on foot and on skis, holding Space crouches and jumps once when it is let go.
// A tap is the plain hop; a long hold reaches the cap and stays there; holding never jumps by itself, not even
// through a landing; a blur while held drops it. Apexes are measured from the sim's state every frame.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, simWait, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = watchErrors(await ctx.newPage());
await boot(page);
// the holds are timed in sim seconds and played at the debug time scale 4 (__levi.timeScale: whole extra frames, the
// sim takes the same steps), so a 3 s hold is still 180 steps
await page.evaluate(() => window.__levi.timeScale(4));
const wait = (ms) => simWait(page, ms / 1000);

// heights from src/sim/jumpCharge.ts and the take-off speeds in src/sim/physics.ts, measured as the sim steps them
const TAP_WALK = 0.528;
const CAP_WALK = 0.95;
const TAP_SKI = 0.69;
const CAP_SKI = 1.16;
const NEAR = 0.07;

// an open, flat spot near the start: nothing to climb within 5 m
const spot = await page.evaluate(() => {
  const L = window.__levi,
    p = L.state.player,
    w = L.world;
  for (let r = 0; r <= 300; r += 15)
    for (let a = 0; a < 6.28; a += 0.5) {
      const x = p.x + Math.cos(a) * r,
        z = p.z + Math.sin(a) * r;
      const h = w.heightAt(x, z);
      let flat = true;
      for (const [dx, dz] of [
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
      ])
        if (Math.abs(w.heightAt(x + dx, z + dz) - h) > 0.06) flat = false;
      const q = { x, y: h, z };
      if (!flat || w.collide(q, 3) || window.__climb?.shapes(x, z, 5).length) continue;
      return { x, z };
    }
  return null;
});
if (!check(!!spot, "an open flat spot near the start")) await finish(browser);

let mode = "walk";
const settle = async () => {
  await page.evaluate((s) => {
    const L = window.__levi;
    L.commands.push({ type: "teleport", x: s.x, z: s.z, yaw: 0 });
  }, spot);
  await until(
    page,
    (s) => {
      const p = window.__levi.state.player;
      return p.mode === s.mode && Math.hypot(p.x - s.x, p.z - s.z) < 0.5 && p.grounded && Math.hypot(p.vx, p.vz) < 0.05;
    },
    { ...spot, mode },
    8000,
  );
  await wait(300);
};
// every take-off (sim ms after rec started) and the highest feet above the ground in each jump, read every sim step
const rec = () =>
  page.evaluate(() => {
    const L = window.__levi;
    const C = L.simClock;
    if (window.__jrec) C.probes.splice(C.probes.indexOf(window.__jrec.f), 1);
    const r = (window.__jrec = { jumps: [], t0: C.ticks, crouch: 0, f: null });
    let was = L.state.player.grounded;
    r.f = () => {
      const p = L.state.player;
      const up = p.y - L.world.heightAt(p.x, p.z);
      if (was && !p.grounded) r.jumps.push({ t: Math.round((C.ticks - r.t0) * C.dt * 1000), apex: 0 });
      if (!p.grounded && r.jumps.length) r.jumps[r.jumps.length - 1].apex = Math.max(r.jumps[r.jumps.length - 1].apex, up);
      if (p.jumpCharge) r.crouch = Math.max(r.crouch, p.jumpCharge.t);
      was = p.grounded;
    };
    C.probes.push(r.f);
  });
const stopRec = () =>
  page.evaluate(() => {
    const r = window.__jrec;
    const P = window.__levi.simClock.probes;
    if (P.includes(r.f)) P.splice(P.indexOf(r.f), 1);
    window.__jrec = null;
    return { jumps: r.jumps, crouch: r.crouch };
  });
const landed = () => until(page, () => window.__levi.state.player.grounded, null, 5000);
const fmt = (r) => `[${r.jumps.map((j) => `${j.t} ms ${j.apex.toFixed(3)} m`).join(", ")}]`;

/** hold Space for `ms` (0 = a plain tap), let go, wait for the landing; the jumps seen from the press on */
async function hold(ms) {
  await settle();
  await rec();
  if (ms) {
    await page.keyboard.down("Space");
    await wait(ms);
    const during = (await page.evaluate(() => window.__jrec.jumps.length)) | 0;
    await page.keyboard.up("Space");
    await wait(200);
    await landed();
    await wait(400);
    return { ...(await stopRec()), during };
  }
  await page.keyboard.press("Space");
  await wait(200);
  await landed();
  await wait(400);
  return { ...(await stopRec()), during: 0 };
}

async function heights(where, tap, cap) {
  let r = await hold(0);
  console.log(`${where} tap: ${fmt(r)}`);
  check(r.jumps.length === 1 && Math.abs(r.jumps[0].apex - tap) < NEAR, `${where}: a tap jumps once, ${r.jumps[0]?.apex.toFixed(2)} m (plain jump ${tap} m)`);
  r = await hold(1000);
  console.log(`${where} hold 1 s: ${fmt(r)} (during the hold ${r.during})`);
  check(r.during === 0, `${where}: holding Space 1 s does not jump`);
  check(
    r.jumps.length === 1 && Math.abs(r.jumps[0].apex - cap) < NEAR,
    `${where}: let go after 1 s, one jump at the cap, ${r.jumps[0]?.apex.toFixed(2)} m (cap ${cap} m)`,
  );
  r = await hold(3000);
  console.log(`${where} hold 3 s: ${fmt(r)} (during the hold ${r.during})`);
  check(r.during === 0, `${where}: holding Space 3 s does not jump`);
  check(
    r.jumps.length === 1 && Math.abs(r.jumps[0].apex - cap) < NEAR,
    `${where}: let go after 3 s, exactly one jump, still at the cap (${r.jumps[0]?.apex.toFixed(2)} m)`,
  );
  return r;
}

// ---- on foot
await settle();
await rec();
await page.keyboard.down("Space");
await wait(2000);
let r = await stopRec();
check(r.jumps.length === 0, `on foot: Space held for 2 s does not jump (jumps ${r.jumps.length})`);
check(r.crouch > 0.85, `on foot: the hold charges in the sim (${r.crouch.toFixed(2)} s, capped at 0.9)`);
await shot(page, "crouch-full");
await rec();
await page.keyboard.up("Space");
await until(page, () => !window.__levi.state.player.grounded, null, 3000);
await until(page, () => window.__levi.state.player.vy <= 0, null, 3000);
await shot(page, "apex-full");
await landed();
r = await stopRec();
check(r.jumps.length === 1, `on foot: letting go after 2 s jumps exactly once (${fmt(r)})`);

await heights("on foot", TAP_WALK, CAP_WALK);

// repeats of a held key (the OS auto-repeat) change nothing
await settle();
await rec();
await page.keyboard.down("Space");
await page.evaluate(() => {
  for (let i = 0; i < 10; i++) window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", repeat: true }));
});
await wait(600);
const dur = (await page.evaluate(() => window.__jrec.jumps.length)) | 0;
await page.keyboard.up("Space");
await wait(200);
await landed();
r = await stopRec();
check(dur === 0 && r.jumps.length === 1, `key repeat while held: no jump during the hold, one on letting go (${dur}, ${r.jumps.length})`);

// held through a landing: one press, one jump
await settle();
await rec();
await page.keyboard.press("Space");
await until(page, () => !window.__levi.state.player.grounded, null, 3000);
await page.keyboard.down("Space");
await landed();
await wait(1500);
const through = (await page.evaluate(() => window.__jrec.jumps.length)) | 0;
await page.keyboard.up("Space");
await wait(300);
await landed();
r = await stopRec();
console.log(`held through a landing: ${fmt(r)}`);
check(through === 1, `Space pressed in the air and held through the landing: no second jump while held (${through} jump)`);

// a blur while held drops the charge without a jump
await settle();
await rec();
await page.keyboard.down("Space");
await wait(800);
await page.evaluate(() => window.dispatchEvent(new Event("blur")));
await wait(200);
const blurCharge = await page.evaluate(() => !!window.__levi.state.player.jumpCharge);
await page.keyboard.up("Space");
await wait(800);
r = await stopRec();
check(!blurCharge && r.jumps.length === 0, `a blur while Space is held drops the jump (charging ${blurCharge}, jumps ${r.jumps.length})`);

// a menu opened while held drops it too
await settle();
await rec();
await page.keyboard.down("Space");
await wait(500);
await page.keyboard.press("KeyH");
await until(page, () => !!document.querySelector(".overlay.help.show"), null, 3000);
await page.keyboard.up("Space");
await page.keyboard.press("KeyH");
await until(page, () => !document.querySelector(".overlay.help.show"), null, 3000);
await wait(600);
r = await stopRec();
check(r.jumps.length === 0, `Help opened while Space is held: no jump (${r.jumps.length})`);

// ---- on skis, standing on the flat
await page.evaluate(() => {
  const L = window.__levi;
  L.state.stats.hasSkis = true;
  L.state.stats.xcSkis = false;
  if (L.state.player.mode !== "ski") L.commands.push({ type: "toggleSkis" });
});
if (check(!!(await until(page, () => window.__levi.state.player.mode === "ski", null, 5000)), "skis on")) {
  mode = "ski";
  await settle();
  await page.keyboard.down("Space");
  await wait(1000);
  const tuck = await page.evaluate(() => !!window.__levi.state.player.jumpCharge && window.__levi.state.player.grounded);
  check(tuck, "on skis: Space held charges, still on the ground");
  await shot(page, "ski-crouch");
  await page.keyboard.up("Space");
  await until(page, () => !window.__levi.state.player.grounded, null, 3000);
  await landed();
  await heights("on skis", TAP_SKI, CAP_SKI);
}

checkNoErrors("jump", page);
await finish(browser);
