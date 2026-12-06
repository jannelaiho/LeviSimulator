// (skirob) Taking skis from people while owning a pair of rental skis: Hold E on the pickpocket prompt snatches a
// pedestrian's skis (carried beside your own pair, the victim is drawn without them, heat goes up); the fence buys the
// carried pair; a slope skier knocked over (npcs.launch, the collision path) offers "Take the skier's skis" on E; Hold Q
// ditches the carried pair in the snow, E picks it up again; Q still puts your own skis on. Skipped when SKIROB_ENABLED is off.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, skipFlagOff, until, shot, watchErrors, checkNoErrors, boot, worldTo } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  await boot(page);
  const A = page;
  if (!(await A.evaluate(() => !!window.__leviSkirob))) await skipFlagOff(browser, "skirob");
  await worldTo(A, 11 * 60); // daytime: skiers carry skis through the village, the slopes are busy
  // own rental skis (most players, most of the time)
  await A.evaluate(() => {
    const s = window.__levi.state;
    s.stats.hasSkis = true;
    if (s.drive) s.drive.skis = null;
    window.__leviSkirob.api.force = 0;
  });
  const prompt = () => A.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
  const tp = (x, z, yaw) =>
    A.evaluate(
      (a) => {
        window.__levi.commands.push({ type: "teleport", ...a });
        window.__levi.rig.yaw = a.yaw;
      },
      { x, z, yaw },
    );
  const heat = () => A.evaluate(() => window.__levi.state.brawl?.heat ?? 0);
  const holdKey = async (k) => {
    await A.keyboard.down(k);
    await A.waitForTimeout(700);
    await A.keyboard.up(k);
    await A.waitForTimeout(500);
  };

  // ---- 1. a pedestrian carrying skis: sneak up behind, Hold E
  const venues = await A.evaluate(() => window.__levi.world.features.venues.map((v) => ({ x: v.door[0], z: v.door[1], name: v.name })));
  let ped = null;
  for (const v of venues.slice(0, 12)) {
    await tp(v.x + 3, v.z + 3, 0);
    await A.waitForTimeout(3500);
    // found and frozen in the same evaluate: a walking carrier has moved on by the next one. Frozen for the
    // approach (a walking target is a timing test, not a feature test); someone in a group follows their leader's
    // trail at the leader's pace, so the leader stops too
    // the pickpocket prompt takes the nearest back in reach, so nobody else may stand within reach of the spot behind
    ped = await A.evaluate(() => {
      const bodies = window.__levi.npcs.bodies;
      const behind = (b) => ({ x: b.x + Math.sin(b.yaw) * 1.1, z: b.z + Math.cos(b.yaw) * 1.1 });
      const alone = (b) => {
        const p = behind(b);
        return !bodies.some((q) => q !== b && q.role && Math.hypot(q.x - p.x, q.z - p.z) < 2.6);
      };
      const c = window.__leviSkirob.carriers(60).find((q) => {
        const b = q.owner === "ped" && !q.fight && bodies.find((o) => o.x === q.x && o.z === q.z);
        return !!b && alone(b);
      });
      const b = c && bodies.find((q) => q.x === c.x && q.z === c.z);
      if (!b) return null;
      for (const q of b.leader ? [b, b.leader] : [b]) {
        q._sp = q.speed;
        q.speed = 0.01;
      }
      window.__skirobB = b;
      return { ...c, behind: { x: b.x + Math.sin(b.yaw) * 1.1, z: b.z + Math.cos(b.yaw) * 1.1, yaw: b.yaw } };
    });
    if (ped) break;
  }
  check(!!ped, `found a pedestrian carrying skis (${JSON.stringify(ped)})`);
  if (ped) {
    const placed = ped.behind;
    await tp(placed.x, placed.z, placed.yaw);
    await A.evaluate((y) => {
      window.__levi.state.player.yaw = y;
    }, placed.yaw);
    const p1 = await until(A, () => /Snatch the skis/.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 8000);
    const pr = await prompt();
    console.log("prompt behind the carrier (owning rental skis):", JSON.stringify(pr));
    check(!!p1 && /Pickpocket/.test(pr), "with own skis: pickpocket prompt with Hold E: Snatch the skis");
    await shot(A, "1_behind_carrier");
    const h0 = await heat();
    // the gap opens during the hold: the key goes down within reach (1.1 m), then the player is 1 m further back, out
    // of the prompt's 1.8 m reach when the hold fires; the snatch still lands on the carrier it was offered for
    await A.keyboard.down("KeyE");
    await A.evaluate((a) => {
      const p = window.__levi.state.player;
      window.__levi.commands.push({ type: "teleport", x: p.x + Math.sin(a.yaw), z: p.z + Math.cos(a.yaw), yaw: a.yaw });
    }, placed);
    await A.waitForTimeout(700);
    await A.keyboard.up("KeyE");
    await A.waitForTimeout(500);
    const hit = await A.evaluate(() => ({ same: window.__leviSkirob.api.victim === window.__skirobB, d: window.__leviSkirob.api.last?.d ?? null }));
    check(
      hit.same && hit.d > 1.8 && hit.d < 2.6,
      `the snatch lands on the carrier it was offered for, out of the prompt's reach by then (${hit.d?.toFixed(2)} m)`,
    );
    await A.evaluate(() => {
      const b = window.__skirobB;
      for (const q of b.leader ? [b, b.leader] : [b]) q.speed = q._sp;
    });
    const r = await A.evaluate(() => {
      const v = window.__leviSkirob.api.victim;
      const s = window.__levi.state;
      return {
        carried: window.__leviSkirob.carried(),
        worn: s.drive?.skis ?? null,
        has: s.stats.hasSkis,
        gone: !!v && window.__leviSkirob.skiless(v),
        carry: v?.carry,
        fight: v?.fight?.mode ?? null,
      };
    });
    console.log("after snatch:", JSON.stringify(r));
    check(!!r.carried && r.carried.itemId >= 900000 && r.has && !r.worn, `the stolen ${r.carried?.label} are carried; the own pair stays the player's`);
    check(r.gone && r.carry === false, "the victim no longer carries skis");
    check(!!r.fight, `the victim reacts (${r.fight})`);
    check((await heat()) > h0, "poliisi heat went up");
    // with no pursuit on, the call is the crime scene: the poliisi know where it happened and why, nothing more
    const intel = await A.evaluate(() => {
      const s = window.__levi.state,
        w = s.wanted,
        it = w?.intel;
      return it ? { src: it.src, d: Math.hypot(it.x - s.player.x, it.z - s.player.z), reason: w.reason, phase: w.phase } : null;
    });
    check(!!intel && intel.src === "crime" && intel.d < 3 && /skis/.test(intel.reason), `the poliisi learn the scene of the snatch (${JSON.stringify(intel)})`);
    check(!/Snatch/.test(await prompt()), "no second snatch while carrying a pair");
    await shot(A, "2_after_snatch");

    // ---- 2. the fence buys the carried pair
    const f = await A.evaluate(() => window.__levi.crime.spots.fence);
    const m0 = await A.evaluate(() => window.__levi.state.stats.money);
    await tp(f.x + 1.2, f.z, Math.PI / 2);
    const p2 = await until(A, () => /Sell the .* to the guy in the tracksuit/.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 6000);
    console.log("prompt at the fence:", JSON.stringify(await prompt()));
    check(!!p2, "fence prompt: Sell the carried pair");
    await shot(A, "3_fence");
    await A.keyboard.press("KeyE");
    await A.waitForTimeout(800);
    const sold = await A.evaluate(() => ({
      carried: window.__leviSkirob.carried(),
      has: window.__levi.state.stats.hasSkis,
      money: window.__levi.state.stats.money,
    }));
    check(!sold.carried && sold.has && sold.money > m0, `sold for €${(sold.money - m0).toFixed(0)}; own skis kept`);
  }

  // ---- 3. a skier knocked over on the slope: E takes their skis (still owning rental skis)
  await A.evaluate(() => {
    const s = window.__levi.state;
    if (s.brawl) s.brawl.heat = 0;
  });
  const lifts = await A.evaluate(() =>
    window.__levi.world.features.lifts.map((l) => ({
      x: l.points[0][0],
      z: l.points[0][1],
      x1: l.points[l.points.length - 1][0],
      z1: l.points[l.points.length - 1][1],
    })),
  );
  let sk = null;
  for (const l of lifts.slice(0, 8)) {
    await tp((l.x + l.x1) / 2 + 25, (l.z + l.z1) / 2, 0);
    await A.waitForTimeout(3500);
    sk = await A.evaluate(() => {
      const p = window.__levi.state.player;
      const list = window.__levi.npcs.skierCol.skiers.filter(
        (q) =>
          q.active && !q.patrol && !q.akja && !q.fight && q.role !== "instructor" && q.kind !== "kid" && q.out === 0 && Math.hypot(q.x - p.x, q.z - p.z) < 120,
      );
      list.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      const q = list[0];
      if (!q) return null;
      window.__skirobS = q;
      window.__levi.npcs.launch(q, -Math.sin(q.yaw) * 2, 1, -Math.cos(q.yaw) * 2, 10); // knocked over (the collision path)
      return { x: q.x, z: q.z, board: q.board };
    });
    if (sk) break;
  }
  check(!!sk, `found a skier to knock over (${JSON.stringify(sk)})`);
  if (sk) {
    await until(A, () => window.__skirobS.fight?.mode === "down", null, 6000);
    const at = await A.evaluate(() => ({ x: window.__skirobS.x, z: window.__skirobS.z }));
    await tp(at.x + 1.4, at.z, Math.PI / 2); // facing -x, toward them
    const p3 = await until(A, () => /Take the .*'s (skis|board)/.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 6000);
    console.log("prompt at the downed skier:", JSON.stringify(await prompt()));
    check(!!p3, "E: Take the skier's skis (owning rental skis)");
    await shot(A, "4_skier_down");
    await A.keyboard.press("KeyE");
    await A.waitForTimeout(800);
    const r = await A.evaluate(() => ({
      carried: window.__leviSkirob.carried(),
      has: window.__levi.state.stats.hasSkis,
      gone: window.__leviSkirob.skiless(window.__skirobS),
      out: window.__skirobS.out,
      prompt: document.querySelector(".hud-prompt")?.innerText ?? "",
    }));
    console.log("after take:", JSON.stringify(r));
    check(!!r.carried && r.has, `the player carries the skier's ${r.carried?.label}`);
    check(r.gone && r.out === 3, "the skier is drawn without skis and walks off on foot afterwards");
    check(/Rob the/.test(r.prompt), `their wallet is the next E (${JSON.stringify(r.prompt)})`);
    await shot(A, "5_skier_robbed");
    // Hold Q ditches the carried pair; E picks it up again; Q still means your own skis
    await holdKey("KeyQ");
    const dropped = await A.evaluate(() => ({
      carried: window.__leviSkirob.carried(),
      ground: (window.__levi.state.carry?.ground ?? []).filter((g) => g.stolen).length,
      mode: window.__levi.state.player.mode,
    }));
    check(!dropped.carried && dropped.ground >= 1 && dropped.mode === "walk", `Hold Q drops the stolen pair in the snow (${JSON.stringify(dropped)})`);
    const p4 = await until(A, () => /Pick up the/.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 4000);
    check(!!p4, `E: Pick up the stolen pair (${JSON.stringify(await prompt())})`);
    await A.keyboard.press("KeyE");
    await A.waitForTimeout(500);
    check(!!(await A.evaluate(() => window.__leviSkirob.carried())), "carried again");
    await A.keyboard.press("KeyQ");
    const on = await until(A, () => window.__levi.state.player.mode === "ski", null, 4000);
    const after = await A.evaluate(() => ({ carried: !!window.__leviSkirob.carried(), worn: window.__levi.state.drive?.skis ?? null }));
    check(!!on && after.carried && !after.worn, "Q puts the player's own skis on; the stolen pair stays carried");
    // booked by the poliisi: the stolen pair goes back to its owner, the player's own skis stay
    await A.evaluate(() => window.__levi.commands.push({ type: "brawl", cmd: { a: "arrested" } }));
    const taken = await until(A, () => !window.__leviSkirob.carried(), null, 8000);
    const booked = await A.evaluate(() => ({ has: window.__levi.state.stats.hasSkis, bust: window.__levi.state.wanted?.bust?.stage ?? null }));
    check(!!taken && booked.has, `an arrest takes the carried stolen pair, not the player's own skis (${JSON.stringify(booked)})`);
  }
  checkNoErrors("skirob", A);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
