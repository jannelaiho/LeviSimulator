// (ride) ride, part 3 of 4: interruptions while mounted (punch, crash, police, conga, short / long teleport,
// vehicle, ice, blackout) end the ride cleanly; a failed mount bolts; a rodeo mount bucks.
import { check, finish, until, shot, sleep } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openRide, goTo } from "../helpers/ride.mjs";
import { need } from "../helpers/part.mjs";
const { browser, page, ev } = await openRide();
// as the old script left it after its village bench: smart animal on, the rider on foot by the village square
await ev(() => {
  window.__levi.ride.smart = true;
});
const sq = await ev(() => window.__levi.world.stats.square);
need(await goTo(page, sq[0], sq[1]), "at the village square (where the old script started this section)");

// helpers: mount the nearest grown roadside reindeer directly (the dice already tested above), off cleanly
const mountWild = () =>
  ev(() => {
    const L = window.__levi,
      R = L.npcs.rideDeer,
      p = L.state.player;
    const d = R.deer
      .filter((d) => d.active && d.scale >= 0.8 && !d.crash && !d.ridden)
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    const c = d && L.ride.find(d.x, d.z);
    if (!c) return false;
    L.ride.mount(L.state, c, false);
    return L.ride.riding;
  });
const clean = () =>
  ev(() => {
    const L = window.__levi,
      p = L.state.player;
    return {
      riding: L.ride.riding,
      mode: p.mode,
      ridden: L.npcs.rideDeer.deer.filter((d) => d.ridden).length,
      figs: (() => {
        let n = 0;
        L.scene.traverse((o) => {
          if (o.name === "ridden-reindeer") n++;
        });
        return n;
      })(),
      cam: +L.ride.camLift().toFixed(2),
      up: +(p.y - L.world.heightAt(p.x, p.z)).toFixed(2),
      ends: L.ride.stats.ends,
    };
  });

// ---- interruptions while mounted end the ride cleanly (reindeer back in its herd, no figure, no lifted camera,
//      nobody floating)
const after = async (what, wantMode) => {
  await sleep(1200);
  const c = await clean();
  check(
    !c.riding && c.ridden === 0 && c.figs === 0 && c.cam < 0.1 && (c.mode !== "walk" || Math.abs(c.up) < 0.35) && (!wantMode || c.mode === wantMode),
    `${what}: ride over, reindeer released (riding ${c.riding}, ridden ${c.ridden}, figures ${c.figs}, cam ${c.cam}, ${c.mode} ${c.up} m above ground)`,
  );
  await until(page, () => window.__levi.state.player.mode === "walk" && !(window.__levi.state.brawl?.downT > 0), null, 20000);
};
// a punch that knocks you down (brawl getHit, as a bouncer / a thrown bottle)
if (await mountWild()) {
  await ev(() => window.__levi.commands.push({ type: "brawl", cmd: { a: "getHit", strength: 2, dx: 1, dz: 0, by: "test", text: "Bonk." } }));
  await after("knocked down by a punch");
}
// hit by a car / shot: the sim crashes you (mode crashed)
if (await mountWild()) {
  await ev(() => {
    const p = window.__levi.state.player;
    p.mode = "crashed";
    p.crashT = 2.5;
    p.grounded = true;
  });
  await after("car hit (crash)");
}
// the police booking (cuffs)
if (await mountWild()) {
  const money = await ev(() => window.__levi.state.stats.money);
  await ev(() => {
    const s = window.__levi.state;
    s.wanted = s.wanted ?? {
      phase: "none",
      level: 0,
      unseen: 0,
      lx: 0,
      lz: 0,
      t: 0,
      reason: "",
      driveHeat: 0,
      msgCd: 0,
      liftMsg: false,
      handoff: null,
      arrests: 0,
    };
    s.wanted.bust = { stage: "cuff", t: 0, tx: null, tz: null, fine: 0, why: "test" };
  });
  await sleep(200);
  await ev((m) => {
    const s = window.__levi.state;
    s.wanted.bust = null;
    s.wanted.phase = "none";
    s.wanted.level = 0;
    s.stats.money = m;
  }, money);
  await after("police cuff you");
}
// a conga line grabs you (busy)
if (await mountWild()) {
  await ev(() => {
    window.__levi.conga.mode = 1;
  });
  await sleep(150);
  await ev(() => {
    window.__levi.conga.mode = 0;
  });
  await after("a conga line / minigame / tour takes you");
}
// a short teleport (a minigame spot) and a long one (a taxi drop, the hypothermia rescue, a world event)
for (const [what, d] of [
  ["put 3 m away (minigame spot)", 3],
  ["teleported far (taxi / rescue / event)", 300],
]) {
  if (await mountWild()) {
    await ev((d) => {
      const p = window.__levi.state.player;
      window.__levi.commands.push({ type: "teleport", x: p.x + d, z: p.z + 0.5, yaw: p.yaw });
    }, d);
    await after(what);
  }
}
// into a vehicle (phone taxi / a car): mode change
if (await mountWild()) {
  await ev(() => {
    const L = window.__levi,
      p = L.state.player;
    p.mode = "drive";
    L.ride.tick(L.state, 1 / 60);
    p.mode = "walk";
  });
  await after("into a vehicle");
}
// through the ice (swimming) / blackout
if (await mountWild()) {
  const ok = await ev(() => {
    const L = window.__levi,
      s = L.state;
    if (!s.ice) return false;
    s.ice.swim = { t: 0 };
    L.ride.tick(s, 1 / 60);
    s.ice.swim = null;
    return true;
  });
  if (ok) await after("through the ice");
  else await ev(() => window.__levi.ride.end(0, "test"));
}
if (await mountWild()) {
  await ev(() => {
    window.__levi.state.blackout = { t: 0, applied: true };
  });
  await sleep(300);
  await ev(() => {
    window.__levi.state.blackout = null;
  });
  await after("blackout");
}
console.log("ends:", JSON.stringify((await clean()).ends));

// ---- failed mounts: it bolts; or it lets you on to buck you off (rodeo)
await ev(() => {
  const s = window.__levi.state;
  s.stats.intox = 0;
});
// (split) E only tries the mount when the ride is E's action there: another E target next to the reindeer (a door,
// "Talk to the reindeer") took the key press in a run. Face it; up to 3 reindeer, nearest first.
const near = async () => {
  for (let k = 0; k < 3; k++) {
    const to = await ev((k) => {
      const L = window.__levi,
        R = L.npcs.rideDeer,
        p = L.state.player;
      const d = R.deer
        .filter((d) => d.active && d.scale >= 0.8 && !d.crash && !d.ridden && !(d.spookT > 0))
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[k];
      if (!d) return null;
      L.commands.push({ type: "teleport", x: d.x + 1.6, z: d.z, yaw: Math.PI / 2 }); // facing it (west)
      L.rig.yaw = Math.PI / 2;
      return { x: d.x + 1.6, z: d.z };
    }, k);
    if (!to) return null;
    // the teleport has happened (not just some other reindeer near where we stood)
    const there = await until(
      page,
      (to) => {
        const L = window.__levi,
          p = L.state.player,
          c = L.ride.find(p.x, p.z);
        return Math.hypot(p.x - to.x, p.z - to.z) < 1 && !!c && c.kind === "wild" && !c.spooked;
      },
      to,
      6000,
    ); // (split) not spooked when E goes: the rolls below assume a calm one
    if (!there) {
      if (k === 2) return null;
      continue;
    }
    const mine = await until(
      page,
      () => /(^|[^D] )E\W+Try to ride the reindeer/.test(window.__leviPromptAll?.() ?? document.querySelector(".hud-prompt")?.innerText ?? ""),
      null,
      1500,
    );
    if (mine || k === 2) return true; // the third one is tried as it is (the check then says what happened)
    console.log("E is not the ride here:", JSON.stringify(await ev(() => window.__leviPromptAll?.() ?? document.querySelector(".hud-prompt")?.innerText)));
  }
  return null;
};
if (await near()) {
  const b0 = await ev(() => window.__levi.ride.stats.bolts);
  console.log(
    "before bolt:",
    JSON.stringify(
      await ev(() => {
        const L = window.__levi,
          p = L.state.player,
          c = L.ride.find(p.x, p.z);
        return {
          c: c && c.kind,
          sp: c && c.spooked,
          ends: L.ride.stats.ends,
          busy: L.ride.o.busy(),
          bench: !!p.bench,
          down: L.state.brawl?.downT,
          mode: p.mode,
        };
      }),
    ),
  );
  await ev(() => {
    window.__rnd = Math.random;
    Math.random = () => 0.7;
  });
  await page.keyboard.press("KeyE");
  await sleep(200);
  await ev(() => {
    Math.random = window.__rnd;
  });
  const st = await ev(() => ({
    bolts: window.__levi.ride.stats.bolts,
    riding: window.__levi.ride.riding,
    spooked: window.__levi.npcs.rideDeer.deer.some((d) => d.spookT > 0),
    ends: window.__levi.ride.stats.ends,
    mounts: window.__levi.ride.stats.mounts,
  }));
  check(st.bolts === b0 + 1 && !st.riding && st.spooked, `a failed mount: the reindeer bolts (${JSON.stringify(st)})`);
  await sleep(700);
  await shot(page, "bolt");
} else console.log("(no wild reindeer for the bolt case)");
await sleep(6000);
if (await near()) {
  await ev(() => {
    window.__levi.ride.calm = false;
    window.__rnd = Math.random;
    Math.random = () => 0.9;
  });
  await page.keyboard.press("KeyE");
  await sleep(200);
  await ev(() => {
    Math.random = window.__rnd;
  });
  const st = await ev(() => ({
    rodeos: window.__levi.ride.stats.rodeos,
    riding: window.__levi.ride.riding,
    buckAt: window.__levi.ride.ride?.buckAt,
    ends: window.__levi.ride.stats.ends,
  }));
  check(st.rodeos >= 1 && st.riding && st.buckAt > 0, `rodeo mount: on, a buck scheduled (${JSON.stringify(st)})`);
  const bucked = await until(page, () => window.__levi.ride.ride?.buckT > 0 || !window.__levi.ride.riding, null, 4000);
  await sleep(250);
  await shot(page, "rodeo-buck");
  check(bucked, "the rodeo reindeer bucks");
  await until(page, () => !window.__levi.ride.riding || window.__levi.ride.ride.buckT <= 0, null, 5000);
  await ev(() => {
    window.__levi.ride.calm = true;
    if (window.__levi.ride.riding) window.__levi.ride.end(0, "test");
  });
  await until(page, () => window.__levi.state.player.mode === "walk", null, 20000);
} else console.log("(no wild reindeer for the rodeo case)");

errorsOk("ride", page, false);
await finish(browser);
