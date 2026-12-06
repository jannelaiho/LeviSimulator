// (climb) climb2, part 1 of 3: a bench. Space beside it hops (no vault unless the keys point into it); facing it
// standing still hops too; W + Space into it vaults / steps onto it; a drunk vault can fail but never gets stuck.
// (The parts of the old tests/climb2.mjs: climb2-hop, climb2-car, climb2-top; shared setup in helpers/climb2.mjs.)
import { check, finish, simWait } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openClimb, findBench } from "../helpers/climb2.mjs";

const { browser, A, tp, rec, stopRec, pstate } = await openClimb();

// ---- 2. a bench: beside it Space hops; facing it standing still hops; W + Space into it vaults / steps onto it
const bench = await findBench(A);
if (check(!!bench, "a bench to stand beside")) {
  const b = bench;
  const bx = b.x + b.nx * b.d,
    bz = b.z + b.nz * b.d;
  // beside it, facing along it
  await tp(bx, bz, Math.atan2(-b.c, b.s));
  await simWait(A, 0.7);
  await rec();
  await A.keyboard.press("Space");
  await simWait(A, 0.9);
  let r = await stopRec();
  console.log(`bench beside: acts ${r.kinds} maxUp ${r.maxUp.toFixed(2)}`);
  check(!r.kinds.length && r.maxUp > 0.2, `beside a bench Space is a plain hop (acts [${r.kinds}], up ${r.maxUp.toFixed(2)})`);
  // facing it, no keys
  await tp(bx, bz, Math.atan2(b.nx, b.nz));
  await simWait(A, 0.7);
  await rec();
  await A.keyboard.press("Space");
  await simWait(A, 0.9);
  r = await stopRec();
  console.log(`bench facing still: acts ${r.kinds} maxUp ${r.maxUp.toFixed(2)}`);
  check(!r.kinds.length && r.maxUp > 0.2, `facing it standing still, Space is a hop too (acts [${r.kinds}])`);
  // W held into it
  await tp(bx, bz, Math.atan2(b.nx, b.nz));
  await simWait(A, 0.7);
  await rec();
  await A.keyboard.down("KeyW");
  await simWait(A, 0.06);
  await A.keyboard.press("Space");
  await simWait(A, 0.5);
  await A.keyboard.up("KeyW");
  await simWait(A, 0.5);
  r = await stopRec();
  console.log(`bench W+Space: acts ${r.kinds}`);
  check(r.kinds.includes(0) || r.kinds.includes(1), `W + Space into it vaults / steps onto it (acts [${r.kinds}])`);
}

// ---- 1. drunk vault: some fail (a stumble / fall), none get stuck. Every wait and key hold is in sim time: on a busy
// machine 1.6 s of wall time can be a fraction of that in the sim, and an act still running then is not stuck
if (bench) {
  let fails = 0,
    stuck = 0;
  const stuckAt = [];
  for (let i = 0; i < 6; i++) {
    const b = bench;
    await tp(b.x + b.nx * b.d, b.z + b.nz * b.d, Math.atan2(b.nx, b.nz));
    await A.evaluate(() => {
      const p = window.__levi.state.player;
      if (p.mode !== "walk") {
        p.mode = "walk";
        p.fall = null;
      }
      window.__levi.state.stats.intox = 84;
    });
    await simWait(A, 0.6);
    await rec();
    await A.keyboard.down("KeyW");
    await simWait(A, 0.06);
    await A.keyboard.press("Space");
    await simWait(A, 0.4);
    await A.keyboard.up("KeyW");
    await simWait(A, 1.6);
    const r = await stopRec();
    const p = await pstate();
    console.log(`drunk vault ${i}: acts ${r.kinds} fail ${r.fail} crashed ${r.crashed}`);
    if (r.fail) fails++;
    if (p.clm >= 0) {
      stuck++;
      // which act is still running, and how long into it: enough to tell a slow act from one that never ends
      stuckAt.push({
        i,
        ...(await A.evaluate(() => {
          const a = window.__levi.state.player.clm;
          return a
            ? {
                k: a.k,
                t: +a.t.toFixed(2),
                dur: a.dur,
                up: +(window.__levi.state.player.y - window.__levi.world.heightAt(window.__levi.state.player.x, window.__levi.state.player.z)).toFixed(2),
              }
            : {};
        })),
      });
    }
  }
  console.log(`drunk vaults: ${fails}/6 failed, ${stuck} stuck`);
  check(stuck === 0, `drunk vaults never get stuck mid-act${stuck ? ` (${JSON.stringify(stuckAt)})` : ""}`);
  if (!fails) console.log("note: no drunk vault failed this run (random, ~35% each at intox 84)");
  await A.evaluate(() => {
    window.__levi.state.stats.intox = 0;
  });
}

errorsOk("A", A, true); // the old climb2's one console-error check (the other parts guard it with a FAIL-only line)
await finish(browser);
