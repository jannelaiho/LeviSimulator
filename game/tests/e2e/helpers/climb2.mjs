// (climb) Shared setup of the climb2-* parts (was one script, tests/climb2.mjs): one player, the recorder of climb
// acts / perch / throws, teleport + "stand on top of" helpers, and the searches for the open lane and the bench.
import { chromium } from "playwright";
import { GPU_ARGS, simWait, until, watchErrors, boot } from "../lib.mjs";

export async function openClimb() {
  const browser = await chromium.launch({ args: GPU_ARGS });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const A = await boot(watchErrors(await ctx.newPage()));
  const tp = (x, z, yaw) =>
    A.evaluate(
      (a) => {
        window.__levi.commands.push({ type: "teleport", ...a });
        window.__levi.rig.yaw = a.yaw;
      },
      { x, z, yaw },
    );
  // the recorder runs on every sim step (window.__levi.simClock.probes), not on drawn frames: a busy machine draws a
  // frame every few steps, and something that lasts only a few steps would fall between two frames
  const rec = () =>
    A.evaluate(() => {
      const r = (window.__crec = { kinds: [], fail: false, maxUp: 0, crashed: false, air: false, thrown: false, settled: 0 });
      const w = window.__levi.world;
      window.__crecProbe = (s) => {
        const p = s.player;
        const k = p.clm ? p.clm.k : -1;
        if (k >= 0 && r.kinds[r.kinds.length - 1] !== k) r.kinds.push(k);
        if (p.clm?.fail) r.fail = true;
        r.maxUp = Math.max(r.maxUp, p.y - w.heightAt(p.x, p.z));
        if (p.mode === "crashed") r.crashed = true;
        if (p.perch && p.perch.air !== undefined) r.air = true;
        if (p.perch?.thrown) r.thrown = true;
        // steps in a row on the feet after being thrown off: landed without going down
        const onFeet = r.thrown && p.mode !== "crashed" && p.grounded && !(p.perch && p.perch.air !== undefined);
        r.settled = onFeet ? r.settled + 1 : 0;
      };
      window.__levi.simClock.probes.push(window.__crecProbe);
    });
  const stopRec = () =>
    A.evaluate(() => {
      const P = window.__levi.simClock.probes,
        i = P.indexOf(window.__crecProbe);
      if (i >= 0) P.splice(i, 1);
      return window.__crec;
    });
  const pstate = () =>
    A.evaluate(() => {
      const p = window.__levi.state.player;
      return {
        x: p.x,
        y: p.y,
        z: p.z,
        up: p.y - window.__levi.world.heightAt(p.x, p.z),
        mode: p.mode,
        clm: p.clm?.k ?? -1,
        perch: !!p.perch && p.perch.air === undefined,
        pid: p.perch?.id ?? null,
        grounded: p.grounded,
        vy: p.vy,
      };
    });
  const prompt = () => A.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
  const setTick = (src) =>
    A.evaluate((src) => {
      window.__climb.glue.onTick = src ? new Function("dt", src) : null;
    }, src);
  // stand the player on top of something at (x, z), feet just above top y: lands there and perches
  const putOn = async (x, z, y) => {
    await A.evaluate(
      (a) => {
        const p = window.__levi.state.player;
        p.mode = "walk";
        p.fall = null;
        p.x = a.x;
        p.z = a.z;
        p.y = a.y + 0.05;
        p.vx = p.vz = p.vy = 0;
        p.grounded = false;
        p.perch = null;
        p.clm = null;
      },
      { x, z, y },
    );
    return until(
      A,
      () => {
        const p = window.__levi.state.player;
        return p.perch && p.perch.air === undefined && p.grounded ? p.perch.id : null;
      },
      null,
      3000,
    ).catch(() => null);
  };
  // waits in sim seconds, and the debug time scale (__levi.timeScale: k whole frames of the same length a drawn frame)
  const wait = (s) => simWait(A, s);
  const fast = (k) => A.evaluate((k) => window.__levi.timeScale(k), k);
  return { browser, A, tp, rec, stopRec, pstate, prompt, setTick, putOn, wait, fast };
}

/**
 * An open straight stretch (20 m along +x free for a car-sized body) near the player (the spawn). `clear`: also
 * nothing to climb (parked cars, benches, roofs) within about that many metres of it, for a rider thrown off a top.
 */
export async function findLane(A, clear = 0) {
  const lane = await A.evaluate((clear) => {
    const p = window.__levi.state.player,
      w = window.__levi.world;
    for (let r = 0; r < 300; r += 12)
      for (let a = 0; a < 6.28; a += 0.5) {
        const x0 = p.x + Math.cos(a) * r,
          z0 = p.z + Math.sin(a) * r;
        let ok = true;
        for (let t = -3; t <= 26 && ok; t += 1) {
          const q = { x: x0 + t, y: 0, z: z0 };
          if (w.collide(q, 1.6) || Math.hypot(q.x - x0 - t, q.z - z0) > 1e-3) ok = false;
          const g = w.heightAt(x0 + t, z0);
          if (Math.abs(g - w.heightAt(x0, z0)) > 1.5) ok = false;
        }
        for (let t = -3; t <= 26 + clear && ok && clear > 0; t += 3)
          for (let dz = -clear; dz <= clear && ok; dz += 3) if (window.__climb.shapes(x0 + t, z0 + dz, 3).length) ok = false;
        if (ok) return { x: x0, z: z0 };
      }
    return null;
  }, clear);
  console.log("lane", lane);
  return lane;
}

/** The nearest bench (0.8-0.9 m high, long and thin) with free ground in front of it. */
export const findBench = (A) =>
  A.evaluate(() => {
    const p = window.__levi.state.player,
      w = window.__levi.world;
    const free = (x, z) => {
      const q = { x, y: 0, z };
      return !w.collide(q, 0.4) && Math.hypot(q.x - x, q.z - z) < 1e-3;
    };
    const out = [];
    for (let dx = -300; dx <= 300; dx += 30)
      for (let dz = -300; dz <= 300; dz += 30)
        for (const sh of window.__climb.shapes(p.x + dx, p.z + dz, 20))
          if (sh.ck === 0 && !sh.circle && sh.h > 0.8 && sh.h < 0.9 && sh.hw > 0.6 && sh.hd < 0.4) {
            const nx = sh.s,
              nz = sh.c,
              d = sh.hd + 0.55;
            if (free(sh.x + nx * d, sh.z + nz * d) && free(sh.x + nx * (d + 1), sh.z + nz * (d + 1)))
              out.push({ x: sh.x, z: sh.z, nx, nz, d, hw: sh.hw, c: sh.c, s: sh.s, dist: Math.hypot(sh.x - p.x, sh.z - p.z) });
          }
    out.sort((a, b) => a.dist - b.dist);
    return out[0] ?? null;
  });
