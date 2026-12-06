// (climb) Climbing on foot (src/sim/climb.ts): Space at a fence vaults it, Space at a parked car's side jumps,
// grabs the roof edge and (W) pulls up; standing on the roof holds (no push-out), walking off the far side is a
// fall back to the ground, a tall building wall only gets a hand slap. Online: B sees A up on the car (remote
// height + the CLIMB_TAG wire code in vcol).
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, untilNode, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  return boot(page, { online: true });
}
const [A, B] = await Promise.all([player(), player()]);
const tp = (P, x, z, yaw) =>
  P.evaluate(
    (a) => {
      window.__levi.commands.push({ type: "teleport", ...a });
      window.__levi.rig.yaw = a.yaw;
    },
    { x, z, yaw },
  );
// record the climb acts the sim goes through (kinds), the highest feet above the terrain, and whether it crashed
const rec = (P) =>
  P.evaluate(() => {
    const r = (window.__crec = { kinds: [], maxUp: 0, crashed: false, stop: false });
    const f = () => {
      const s = window.__levi.state,
        p = s.player;
      const k = p.clm ? p.clm.k : -1;
      if (k >= 0 && r.kinds[r.kinds.length - 1] !== k) r.kinds.push(k);
      r.maxUp = Math.max(r.maxUp, p.y - window.__levi.world.heightAt(p.x, p.z));
      if (p.mode === "crashed") r.crashed = true;
      if (!r.stop) requestAnimationFrame(f);
    };
    f();
  });
const stopRec = (P) => P.evaluate(() => ((window.__crec.stop = true), window.__crec));
const pstate = (P) =>
  P.evaluate(() => {
    const p = window.__levi.state.player;
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      up: p.y - window.__levi.world.heightAt(p.x, p.z),
      mode: p.mode,
      clm: p.clm?.k ?? -1,
      perch: !!p.perch && p.perch.air === undefined,
      grounded: p.grounded,
    };
  });

check(await A.evaluate(() => !!window.__climb), "climbing glue present (window.__climb)");

// candidates around the spawn: shapes with a height from World.climbShapes (src/world/queries.ts)
const cands = await A.evaluate(() => {
  const p = window.__levi.state.player,
    w = window.__levi.world;
  const seen = new Set(),
    fences = [],
    cars = [],
    walls = [];
  const free = (x, z) => {
    const q = { x, y: 0, z };
    return !w.collide(q, 0.45) && Math.hypot(q.x - x, q.z - z) < 1e-3;
  };
  for (let dx = -400; dx <= 400; dx += 40)
    for (let dz = -400; dz <= 400; dz += 40)
      for (const sh of window.__climb.shapes(p.x + dx, p.z + dz, 30)) {
        const key = `${sh.ck}:${sh.x.toFixed(2)}:${sh.z.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (sh.ck === 0 && !sh.circle && sh.h >= 0.95 && sh.h <= 1.2 && Math.min(sh.hw, sh.hd) <= 0.15 && Math.max(sh.hw, sh.hd) >= 0.9) {
          const nx = sh.hd <= 0.15 ? sh.s : sh.c,
            nz = sh.hd <= 0.15 ? sh.c : -sh.s;
          const g0 = w.heightAt(sh.x + nx, sh.z + nz),
            g1 = w.heightAt(sh.x - nx, sh.z - nz);
          if (Math.abs(g0 - g1) < 0.25 && free(sh.x + nx * 1.1, sh.z + nz * 1.1) && free(sh.x - nx * 1.0, sh.z - nz * 1.0))
            fences.push({ x: sh.x, z: sh.z, nx, nz, h: sh.h });
        } else if (sh.ck === 1 && sh.id === -1) {
          const nx = sh.c,
            nz = -sh.s;
          if (free(sh.x + nx * 1.7, sh.z + nz * 1.7) && free(sh.x - nx * 1.9, sh.z - nz * 1.9))
            cars.push({ x: sh.x, z: sh.z, nx, nz, hw: sh.hw, base: sh.base, h: sh.h });
        } else if (sh.ck === 6 && sh.poly && sh.base + sh.h - w.heightAt(sh.poly[0], sh.poly[1]) > 5) {
          const P = sh.poly;
          for (let i = 0; i + 3 < P.length; i += 2) {
            const ax = P[i],
              az = P[i + 1],
              bx = P[i + 2],
              bz = P[i + 3],
              l = Math.hypot(bx - ax, bz - az);
            if (l < 6) continue;
            let nx = (bz - az) / l,
              nz = -(bx - ax) / l;
            const mx = (ax + bx) / 2,
              mz = (az + bz) / 2;
            if (!free(mx + nx * 1.0, mz + nz * 1.0)) {
              nx = -nx;
              nz = -nz;
            }
            if (free(mx + nx * 1.0, mz + nz * 1.0) && free(mx + nx * 2.5, mz + nz * 2.5)) {
              walls.push({ x: mx, z: mz, nx, nz, top: sh.base + sh.h });
              break;
            }
          }
        }
      }
  const d = (q) => Math.hypot(q.x - p.x, q.z - p.z);
  fences.sort((a, b) => d(a) - d(b));
  cars.sort((a, b) => d(a) - d(b));
  walls.sort((a, b) => d(a) - d(b));
  return { fences: fences.slice(0, 6), cars: cars.slice(0, 6), walls: walls.slice(0, 3), n: seen.size };
});
console.log(`shapes scanned ${cands.n}: ${cands.fences.length} fences, ${cands.cars.length} parked cars, ${cands.walls.length} tall walls`);

// --- vault a fence: Space in front of it, land on the far side on your feet
let vaulted = false;
for (const f of cands.fences.slice(0, 4)) {
  await tp(A, f.x + f.nx * 1.0, f.z + f.nz * 1.0, Math.atan2(f.nx, f.nz));
  // B watches from the side, 5 m along the fence, looking at the vault
  const tx = -f.nz,
    tz = f.nx,
    bx = f.x + tx * 5 + f.nx * 0.3,
    bz = f.z + tz * 5 + f.nz * 0.3;
  await tp(B, bx, bz, Math.atan2(bx - f.x, bz - f.z));
  await A.waitForTimeout(1500);
  await rec(A);
  await A.keyboard.down("KeyW"); // the keys point into it (standing still, Space is a plain hop)
  await A.waitForTimeout(40);
  await A.keyboard.press("Space");
  await A.waitForTimeout(150);
  await A.keyboard.up("KeyW");
  await A.waitForTimeout(120);
  if (!vaulted) await Promise.all([shot(B, "vault_side"), shot(A, "vault")]);
  await A.waitForTimeout(1200);
  const r = await stopRec(A);
  const p = await pstate(A);
  const side = (p.x - f.x) * f.nx + (p.z - f.z) * f.nz;
  console.log(`fence @${f.x.toFixed(1)},${f.z.toFixed(1)} h ${f.h}: acts ${r.kinds} side ${side.toFixed(2)} maxUp ${r.maxUp.toFixed(2)} crashed ${r.crashed}`);
  if (r.kinds.includes(0) && side < -0.2) {
    vaulted = true;
    check(!r.crashed && p.mode === "walk", "landed on the feet after the vault");
    check(r.maxUp > f.h - 0.1, `the body went over the top (feet up ${r.maxUp.toFixed(2)} m, fence ${f.h} m)`);
    break;
  }
}
check(vaulted, "Space at a fence vaults it (far side reached via the vault act)");

// --- mantle a parked car roof: Space at its side (leap + grab), W pulls up; stand there; B sees it
const idA = await A.evaluate(() => window.__leviNet.selfId);
let roofed = null;
for (const c of cands.cars.slice(0, 4)) {
  const yaw = Math.atan2(c.nx, c.nz);
  await tp(A, c.x + c.nx * (c.hw + 0.75), c.z + c.nz * (c.hw + 0.75), yaw);
  await tp(B, c.x + c.nx * 6, c.z + c.nz * 6, yaw);
  await A.waitForTimeout(800);
  await rec(A);
  await A.keyboard.press("Space");
  await A.waitForTimeout(450);
  await shot(A, "hang");
  await A.keyboard.down("KeyW");
  const on = await until(
    A,
    () => {
      const p = window.__levi.state.player;
      return !p.clm && p.perch && p.perch.air === undefined ? true : null;
    },
    null,
    4000,
  );
  await A.keyboard.up("KeyW");
  const r = await stopRec(A);
  const p = await pstate(A);
  console.log(`car @${c.x.toFixed(1)},${c.z.toFixed(1)}: acts ${r.kinds} up ${p.up.toFixed(2)} perch ${p.perch}`);
  if (on && p.up > 1.1) {
    roofed = c;
    check(r.kinds.includes(5) && r.kinds.includes(3), `leap, hang, pull-up (acts ${r.kinds})`);
    break;
  }
}
if (check(!!roofed, "Space + W at a parked car gets you onto its roof")) {
  const c = roofed;
  await A.waitForTimeout(1500);
  const p = await pstate(A);
  check(
    p.perch && p.up > 1.2 && p.mode === "walk" && Math.abs(p.x - c.x) + Math.abs(p.z - c.z) < 3,
    `standing on the roof holds (up ${p.up.toFixed(2)} m, not pushed off)`,
  );
  const seen = await untilNode(
    () =>
      B.evaluate((id) => {
        const r = window.__leviNet.remotes.map.get(id);
        if (!r?.cur || !r.visible) return false;
        const tag = r.cur.vcol >> 20 === 7;
        return tag && r.head.y - window.__levi.world.heightAt(r.cur.x, r.cur.z) > 1.1;
      }, idA),
    15000,
    200,
  );
  check(!!seen, "B sees A up on the car (climb wire code + remote height)");
  await shot(A, "roof_stand");
  await shot(B, "roof_remote"); // B looks at A up on the car
  // walk off the far side: a short fall, back on the ground on your feet
  await A.evaluate(
    (y) => {
      window.__levi.rig.yaw = y;
    },
    Math.atan2(c.nx, c.nz),
  );
  await A.keyboard.down("KeyW");
  await A.waitForTimeout(1200);
  await A.keyboard.up("KeyW");
  await A.waitForTimeout(900);
  const q = await pstate(A);
  check(!q.perch && q.up < 0.3 && q.mode === "walk", `walking off the roof drops you back to the ground (up ${q.up.toFixed(2)}, ${q.mode})`);
}

// --- a tall wall: hands slap it, no climb
const wall = cands.walls[0];
if (check(!!wall, "a tall building wall to try")) {
  await tp(A, wall.x + wall.nx * 0.75, wall.z + wall.nz * 0.75, Math.atan2(wall.nx, wall.nz));
  await A.waitForTimeout(800);
  await rec(A);
  await A.keyboard.press("Space");
  await A.waitForTimeout(1500);
  const r = await stopRec(A);
  const p = await pstate(A);
  console.log(`wall: acts ${r.kinds} up ${p.up.toFixed(2)}`);
  check(!r.kinds.includes(2) && !r.kinds.includes(3) && p.up < 0.4 && !p.perch, "a wall too high is not climbed");
  check(r.kinds.includes(4), "the hands slap the wall instead");
}

checkNoErrors("A", A);
checkNoErrors("B", B);
await finish(browser);
