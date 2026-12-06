// Hunting (offline): what the game makes of each kill. With a licence a hare is legal game and its meat can be
// taken; the hunting party lets you join and a moose shot with them (and a permit) is legal; without a licence
// a hare is poaching; a wolverine is protected; a reindeer is somebody's; a pistol only wounds a bear.
// (huntheat) Where a shot is fired decides whether people hearing it matters: in the woods walkers 20-45 m away
// (a snowshoe group pinned there) do not turn a legal hare or moose into a police matter; the same shot with the
// same walkers in the village square, outside a bar, on a piste and beside a road still does; and a shot that
// passes 3 m from a person is an offence even in the woods.
//
// Shots are aimed, not fired from the hip: the test points the game camera at the animal from 3 m away on the
// player's line of fire and fires down the crosshair (the game's own aimed-fire path), so trees, slopes and
// spread cannot make a shot miss. A shot that still fails is repeated.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await page.routeWebSocket(/.*/, (ws) => ws.close()); // offline: state.time is ours, nobody else in the woods
await boot(page);

const SPOT = { x: -1294, z: -914 }; // forest west of the village
const hunt = () =>
  page.evaluate(() => {
    const L = window.__levi;
    return { ...L.hunt.debug(), heat: +(L.state.brawl?.heat ?? 0).toFixed(1) };
  });
const logged = (h, re) => h.log.some((l) => re.test(l));
/** in-page: the hunt log has an entry matching the source of `re` */
const untilLogged = (re, timeout = 5000) => until(page, (src) => window.__levi.hunt.debug().log.some((l) => new RegExp(src).test(l)), re.source, timeout);

/**
 * A clean start for a case: noon, rich, no animals around, nobody after us, standing in the woods. `at` given =
 * go exactly there; otherwise the place nearest to SPOT that the game calls the wilds (guns.place() === "": no
 * village, houses, piste, lift or road with traffic near), 25 m clear of any road or track (src/player/hunting.ts
 * fines a shot next to one) and 80 m clear of people (so only the walkers a case pins there are around).
 */
async function reset(at) {
  const to = await page.evaluate(
    ([at, SPOT]) => {
      const L = window.__levi,
        s = L.state;
      s.time = 12 * 60;
      s.stats.money = 2000;
      L.forest.clear();
      // a bear left from an earlier case (the wounded one charges) would walk into the next case's line of fire
      for (const b of L.npcs.bears.list) b.active = false;
      if (s.brawl) s.brawl.heat = 0;
      if (s.wanted) Object.assign(s.wanted, { phase: "none", level: 0, unseen: 0, t: 0, handoff: null, bust: null });
      if ("policeComing" in s) s.policeComing = false;
      let to = at;
      if (!to) {
        const people = L.npcs.bodies.filter(
          (b) => b.role && !["driver", "reindeer", "hunter"].includes(b.role) && !(b.r > 1.2) && !["bear", "moose", "deer", "wild"].includes(b.kind),
        );
        const clear = (x, z) => Math.min(1e9, ...people.map((b) => Math.hypot(b.x - x, b.z - z)));
        const spots = [];
        for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) spots.push({ x: SPOT.x + i * 40, z: SPOT.z + j * 40, off: Math.hypot(i, j) });
        const wild = (x, z) =>
          L.crime.guns.place(x, z) === "" &&
          ![0, 1, 2, 3, 4, 5, 6, 7].some((k) => L.world.isOnRoad(x + Math.cos(k * 0.785) * 25, z + Math.sin(k * 0.785) * 25)) &&
          !L.world.isOnRoad(x, z);
        for (let i = 4; i <= 6; i++)
          for (let j = -i; j <= i; j++)
            for (const [a, b] of [
              [i, j],
              [-i, j],
              [j, i],
              [j, -i],
            ])
              spots.push({ x: SPOT.x + a * 40, z: SPOT.z + b * 40, off: Math.hypot(a, b) });
        spots.sort((a, b) => a.off - b.off);
        to = spots.find((q) => clear(q.x, q.z) > 80 && wild(q.x, q.z)) ?? spots.find((q) => wild(q.x, q.z)) ?? spots[0];
      }
      L.commands.push({ type: "teleport", x: to.x, z: to.z, yaw: 0.6 });
      return { x: to.x, z: to.z };
    },
    [at ?? null, SPOT],
  );
  await until(
    page,
    ({ x, z }) => {
      const p = window.__levi.state.player;
      return Math.hypot(p.x - x, p.z - z) < 3;
    },
    to,
    5000,
  );
  return to;
}
/** Buy the gun and a box of ammunition, draw it. */
async function arm(w) {
  await page.evaluate((w) => {
    const L = window.__levi;
    for (const op of ["buy", "ammo", "draw"]) L.commands.push({ type: "crime", cmd: { a: "gun", op, w } });
  }, w);
  return (await until(page, (w) => window.__levi.crime.guns.drawn() === w, w, 5000)) === true;
}
/**
 * Aimed shots at a target until the hunt log has an entry matching `done` (or `max` shots are gone).
 * target: { animal: kind } (small forest animal, held still) | { reindeer: true } | { bear: true } | { moose: true }.
 * Returns { shots, hits: [what each shot hit], found }.
 */
const fire = (target, done, max = 6) =>
  page.evaluate(
    async ({ target, done, max }) => {
      const L = window.__levi,
        g = L.crime.guns,
        p = L.state.player;
      const re = new RegExp(done);
      const ok = () => L.hunt.debug().log.some((l) => re.test(l));
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const near = (list) => list.map((b) => ({ b, d: Math.hypot(b.x - p.x, b.z - p.z) })).sort((a, b) => a.d - b.d)[0]?.b ?? null;
      const find = () => {
        if (target.animal) {
          const a = near(L.npcs.forest.animals.filter((q) => q.active && q.kind === target.animal && q.state !== "dead"));
          if (a) {
            a.v = 0;
            a.state = "stand";
          } // hold still
          return a ? (a.body ?? a) : null;
        }
        if (target.reindeer) return near(L.npcs.bodies.filter((b) => b.role === "reindeer" && b.active !== false && !b.fight));
        if (target.bear) return near(L.npcs.bears.list.filter((b) => b.active && b.state !== "killed"));
        if (target.moose) return near(L.npcs.moose.list.filter((m) => m.active && m.state !== "killed"));
        if (target.point) return { x: target.point.x, y: L.world.heightAt(target.point.x, target.point.z), z: target.point.z, h: 0.3 }; // (huntheat) a patch of snow
        return null;
      };
      // who the game counts as a witness of a shot: anyone but animals and hunters within 50 m (or the village)
      const heard = new Set();
      const witnesses = () => {
        if (L.world.venueNear(p.x, p.z, 170)) heard.add("the village");
        for (const b of L.npcs.bodies)
          if (
            b.role &&
            !["driver", "reindeer", "hunter"].includes(b.role) &&
            !(b.r > 1.2) &&
            !["bear", "moose", "deer", "wild"].includes(b.kind) &&
            Math.hypot(b.x - p.x, b.z - p.z) < 50
          )
            heard.add(`${b.role} at ${Math.hypot(b.x - p.x, b.z - p.z) | 0} m`);
      };
      const hits = [];
      let shots = 0,
        found = false,
        last = null;
      for (let i = 0; i < max && !ok(); i++) {
        // the gun cycles or reloads; an empty magazine is reloaded first, as its trigger would only start the reload
        for (let f = 0; f < 400; f++) {
          const st = g.debug();
          if (st.cd <= 0 && !st.reloading && st.loaded !== 0) break;
          if (st.loaded === 0 && !st.reloading) g.reloadKey();
          await frame();
        }
        window.__pin?.(); // (huntheat) walkers pinned where the case wants them
        await frame();
        await frame();
        const b = find();
        if (!b) {
          await frame();
          continue;
        }
        found = true;
        // turn to it; camera on the line of fire, 3 m short of it, looking at the middle of the body
        const dx = b.x - p.x,
          dz = b.z - p.z,
          d = Math.hypot(dx, dz) || 1;
        const yaw = Math.atan2(-dx, -dz);
        p.yaw = yaw;
        L.rig.yaw = yaw;
        const back = Math.min(3, d * 0.8),
          h = b.h ?? 1.4;
        const cam = L.camera;
        cam.position.set(b.x - (dx / d) * back, b.y + h * 0.5 + 0.6, b.z - (dz / d) * back);
        cam.lookAt(b.x, b.y + h * 0.5, b.z);
        cam.updateMatrixWorld(true);
        witnesses();
        g.aim = 1; // shouldered: the shot goes down the crosshair
        // (freeze) the shot flies from the chest, not the camera: a trunk between you and it eats every round (the spot
        // is picked away from people, so the forest in between changes run to run). Step aside like a hunter would
        // (up to ±3 m, sideways to the line of fire) until the line is clear.
        if (target.animal || target.moose || target.bear) {
          const clear = () => {
            const sv = g.solve();
            return !sv || g.cast(sv.o, sv.d, 0, sv.dist + 0.5, L.state).hit.k !== "tree";
          };
          const sx = p.x,
            sz = p.z,
            nx = -dz / d,
            nz = dx / d;
          for (const off of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, 3, -3]) {
            p.x = sx + nx * off;
            p.z = sz + nz * off;
            p.y = L.world.heightAt(p.x, p.z);
            if (clear()) break;
          }
        }
        const before = g.fired;
        if (!g.swing("punch")) {
          hits.push("no gun in hand");
          break;
        }
        // a trigger pull that fired nothing leaves the previous case's shot in g.last: never read that one
        if (g.fired === before) {
          hits.push("did not fire");
          continue;
        }
        shots++;
        for (let f = 0; f < 6 && !ok(); f++) await frame();
        last = g.last;
        hits.push((last?.hits ?? []).join("+") || "nothing");
      }
      return { shots, hits, found, ok: ok(), heard: [...heard], place: last?.place ?? "?", danger: last?.danger ?? "", tag: last?.heat ?? "" };
    },
    { target, done: done.source, max },
  );
/** (huntheat) in the woods nobody's hearing makes a legal shot a crime: no heat, unconditionally */
const quiet = (r, h) => h.heat === 0;
/** Heat reaches the sim a step after the kill is judged: wait for it. */
const heatOver = (n) => until(page, (n) => (window.__levi.state.brawl?.heat ?? 0) > n, n, 5000);
const told = (r) =>
  `${r.shots} shot${r.shots === 1 ? "" : "s"}: ${r.hits.join(", ") || "none"}${r.heard.length ? `; heard by ${r.heard.join(", ")}` : ""}; place ${r.place || "?"}${r.danger ? `, endangering ${r.danger}` : ""}`;
/**
 * (huntheat) A snowshoe group (a guide + walkers, src/npc/forestLife.ts) pinned around the player: rel = [{ d, a }]
 * (distance, bearing in radians from the line of fire toward `to`; pi = behind), or [{ along, side }] (metres
 * along / beside the line of fire). Re-pinned before every shot (window.__pin). Returns how many are placed.
 */
async function walkers(to, rel) {
  await page.evaluate(() => {
    const L = window.__levi;
    if (!L.npcs.forest.scenes.some((s) => s.active && s.kind === "snowshoe")) L.forest.scene("snowshoe");
  });
  await until(page, () => window.__levi.npcs.forest.scenes.some((s) => s.active && s.kind === "snowshoe" && s.people.length > 0), null, 5000);
  return page.evaluate(
    ([to, rel]) => {
      const L = window.__levi,
        p = L.state.player;
      const dx = to.x - p.x,
        dz = to.z - p.z,
        l = Math.hypot(dx, dz) || 1,
        fx = dx / l,
        fz = dz / l;
      const sc = L.npcs.forest.scenes.find((s) => s.active && s.kind === "snowshoe");
      const at = rel.map((r) => {
        if (r.along !== undefined) return { x: p.x + fx * r.along - fz * r.side, z: p.z + fz * r.along + fx * r.side };
        const c = Math.cos(r.a),
          s = Math.sin(r.a);
        return { x: p.x + (fx * c - fz * s) * r.d, z: p.z + (fz * c + fx * s) * r.d };
      });
      window.__pin = () => {
        sc.c = 1;
        sc.st = 0; // the guide has stopped to point out tracks
        sc.people.forEach((q, i) => {
          const w = at[i % at.length];
          q.x = q.tx = w.x + (i >= at.length ? 1.5 : 0);
          q.z = q.tz = w.z;
          q.v = 0;
          q.mode = "stand";
        });
      };
      window.__pin();
      return sc.people.length;
    },
    [to, rel],
  );
}
const unpin = () =>
  page.evaluate(() => {
    window.__pin = null;
  });
/** (huntheat) the people the shot counted as within earshot (50 m) include the pinned walkers */
const walkersHeard = (r) => r.heard.some((w) => /^(guide|snowshoer) /.test(w));
/** (huntheat) where the next shot goes: 14 m ahead of the player */
const ahead = () =>
  page.evaluate(() => {
    const p = window.__levi.state.player;
    return { x: p.x - Math.sin(p.yaw) * 14, z: p.z - Math.cos(p.yaw) * 14 };
  });
const BEHIND = [
  { d: 22, a: Math.PI },
  { d: 30, a: 2.2 },
  { d: 38, a: -2.4 },
  { d: 44, a: 1.7 },
]; // 20-45 m, off the line of fire
/** Spawn a small animal `dist` m away and wait until it stands there. */
async function spawn(kind, dist) {
  await page.evaluate(([kind, dist]) => window.__levi.forest.spawnNear(kind, dist), [kind, dist]);
  return until(page, (kind) => window.__levi.npcs.forest.animals.some((a) => a.active && a.kind === kind), kind, 5000);
}

// ---- 1. licensed: a hare is legal game, and you can take the meat
await reset();
await page.evaluate(() => window.__levi.hunt.licence());
check((await hunt()).licensed, "hunting licence for today");
check(await arm("shotgun"), "shotgun bought and drawn");
await spawn("hare", 12);
const hareAt = await page.evaluate(() => {
  const a = window.__levi.npcs.forest.animals.find((q) => q.active && q.kind === "hare");
  return a ? { x: a.x, z: a.z } : null;
});
const nW = hareAt ? await walkers(hareAt, BEHIND) : 0;
let r = await fire({ animal: "hare" }, /^legal hare/);
let h = await hunt();
check(nW > 0 && walkersHeard(r), `walkers 20-45 m away when the hare is shot (${nW} pinned; ${told(r)})`);
check(
  logged(h, /^legal hare/) && h.kills.hare === 1 && quiet(r, h) && r.place === "wild",
  `licensed hare is a legal kill in the woods, no heat even with walkers in earshot (${told(r)}; heat ${h.heat})`,
);
await unpin();
await shot(page, "hare");
// walk up to the carcass and take it (E)
const carcass = await page.evaluate(() => {
  const L = window.__levi,
    p = L.state.player;
  const a = L.npcs.forest.animals
    .filter((q) => q.active && q.kind === "hare")
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  if (!a) return null;
  L.commands.push({ type: "teleport", x: a.x + 0.9, z: a.z + 0.9, yaw: Math.atan2(0.9, 0.9) });
  return { x: a.x, z: a.z, state: a.state };
});
if (carcass) {
  await until(
    page,
    ({ x, z }) => {
      const p = window.__levi.state.player;
      return Math.hypot(p.x - x, p.z - z) < 2.5;
    },
    carcass,
    5000,
  );
  for (let i = 0; i < 6 && !(await untilLogged(/^take hare/, 400)); i++)
    await page.evaluate(({ x, z }) => {
      const L = window.__levi,
        p = L.state.player;
      const y = Math.atan2(-(x - p.x), -(z - p.z));
      p.yaw = y;
      L.rig.yaw = y;
      L.npcs.talk(p.x, p.z, y);
    }, carcass);
}
h = await hunt();
check(logged(h, /^take hare .* legal$/) && h.meat > 0, `took the hare: ${h.meat} kg of game (log: ${h.log.filter((l) => /hare/.test(l)).join(" | ")})`);

// ---- 2. the hunting party: join with a moose permit, shoot the bull they drive across
await reset();
await page.evaluate(() => {
  const L = window.__levi;
  L.hunt.licence(true);
  L.forest.scene("hunters");
});
check((await hunt()).moosePermit, "moose permit for today");
check(await arm("rifle"), "rifle bought and drawn");
const hunter = await until(
  page,
  () => {
    const q = window.__levi.npcs.forest.people.find((q) => q.active && q.body.role === "hunter");
    return q ? { x: q.x, z: q.z } : null;
  },
  null,
  8000,
);
check(!!hunter, "a hunting party is in the woods");
if (hunter) {
  await page.evaluate(({ x, z }) => window.__levi.commands.push({ type: "teleport", x: x + 1.5, z: z + 1.5, yaw: Math.atan2(1.5, 1.5) }), hunter);
  await until(
    page,
    ({ x, z }) => {
      const p = window.__levi.state.player;
      return Math.hypot(p.x - x, p.z - z) < 6;
    },
    hunter,
    5000,
  );
  // E to the nearest hunter (they walk: face them again on every try)
  for (let i = 0; i < 8 && !(await until(page, () => window.__levi.hunt.debug().joined, null, 400)); i++)
    await page.evaluate(() => {
      const L = window.__levi,
        p = L.state.player;
      const q = L.npcs.forest.people
        .filter((q) => q.active && q.body.role === "hunter")
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (!q) return;
      const y = Math.atan2(-(q.x - p.x), -(q.z - p.z));
      p.yaw = y;
      L.rig.yaw = y;
      L.npcs.talk(p.x, p.z, y);
    });
}
h = await hunt();
check(h.joined && logged(h, /^joined$/), "joined the hunting party (E to a hunter)");
await shot(page, "party");
// (huntheat) face away from the party first: joining faced a hunter, and a bull driven out right behind them would
// be a shot past a person (the game calls that endangerment)
await page.evaluate(() => {
  const L = window.__levi,
    p = L.state.player;
  const hs = L.npcs.forest.people.filter((q) => q.active && q.body.role === "hunter");
  // the heading (of 32) furthest in angle from every hunter: forward = (-sin y, -cos y)
  let best = p.yaw,
    bestA = -1;
  for (let k = 0; k < 32; k++) {
    const y = (k / 32) * Math.PI * 2,
      fx = -Math.sin(y),
      fz = -Math.cos(y);
    const a = Math.min(
      Math.PI,
      ...hs.map((q) => {
        const dx = q.x - p.x,
          dz = q.z - p.z;
        return Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1))));
      }),
    );
    if (a > bestA) (bestA = a), (best = y);
  }
  p.yaw = best;
  L.rig.yaw = best;
});
// and let the line form abreast (src/npc/forestLife.ts stepJoined): nobody within 35 degrees of the muzzle
await page.waitForTimeout(1500); // the NPC side picks up the new heading, the party turns with it
await until(
  page,
  () => {
    const L = window.__levi,
      p = L.state.player,
      fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    return L.npcs.forest.people
      .filter((q) => q.active && q.body.role === "hunter")
      .every((q) => {
        const dx = q.x - p.x,
          dz = q.z - p.z;
        return dx * fx + dz * fz < Math.hypot(dx, dz) * 0.82;
      });
  },
  null,
  8000,
);
const bull = await page.evaluate(() => {
  const L = window.__levi;
  if (!L.npcs.forest.joinedHunt()) return null;
  const m = L.npcs.spawnMoose(35, "bull");
  return m ? { x: m.x, z: m.z } : null;
});
check(!!bull, "a bull moose comes across ahead of the line");
const nW2 = bull ? await walkers(bull, BEHIND) : 0;
check(!!(await page.evaluate(() => window.__levi.npcs.forest.joinedHunt())), `still with the hunting party, walkers pinned 20-45 m behind (${nW2})`);
r = await fire({ moose: true }, /^moose /, 10);
h = await hunt();
check(walkersHeard(r), `walkers in earshot of the moose shot (${told(r)})`);
check(
  logged(h, /^moose legal$/) && h.kills.moose === 1 && quiet(r, h),
  `moose shot with the party and a permit is legal, no heat (${told(r)}; log: ${h.log.filter((l) => /moose/.test(l)).join(" | ")}; heat ${h.heat})`,
);
await unpin();
check(h.meat > 2.5, `a share of the moose meat (${h.meat} kg of game now)`);
await shot(page, "moose");

// ---- 3. no licence: the same hare is poaching
await reset();
await page.evaluate(() => window.__levi.hunt.reset());
check(!(await hunt()).licensed && (await arm("shotgun")), "no licence, shotgun drawn");
await spawn("hare", 12);
r = await fire({ animal: "hare" }, /^nolicence hare/);
await heatOver(10);
h = await hunt();
check(logged(h, /^nolicence hare/) && h.heat > 10, `hare without a licence is poaching (${told(r)}; heat ${h.heat})`);

// ---- 4. protected: a wolverine, licence or not
await reset();
await page.evaluate(() => window.__levi.hunt.licence());
check(await arm("rifle"), "licence again, rifle drawn");
await spawn("wolverine", 16);
r = await fire({ animal: "wolverine" }, /^protected wolverine/);
await heatOver(50);
h = await hunt();
check(logged(h, /^protected wolverine/) && h.heat > 50, `wolverine is protected: heavy heat (${told(r)}; heat ${h.heat})`);
await shot(page, "wolverine");

// ---- 5. somebody's reindeer
const deer = await page.evaluate(() => {
  const L = window.__levi,
    p = L.state.player;
  const b = L.npcs.bodies
    .filter((b) => b.role === "reindeer" && b.active !== false && !b.fight)
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  return b ? { x: b.x + 10, z: b.z + 10 } : null;
});
check(!!deer, "a reindeer is around");
if (deer) {
  await reset(deer);
  await arm("rifle");
  r = await fire({ reindeer: true }, /^kill reindeer/);
  await heatOver(40);
  h = await hunt();
  check(
    logged(h, /^kill reindeer/) && logged(h, /^heat \d+: killing someone's reindeer/) && h.heat > 40,
    `shooting a reindeer: it is someone's (${told(r)}; heat ${h.heat}; log: ${h.log.slice(-3).join(" | ")})`,
  );
}

// ---- 6. a bear and a pistol: wounded, not dead
await reset();
check(await arm("pistol"), "pistol drawn");
await page.evaluate(() => void window.__levi.npcs.spawnBear(14));
await until(page, () => window.__levi.npcs.bears.list.some((b) => b.active), null, 5000);
r = await fire({ bear: true }, /^bear wounded/, 4);
const bear = await page.evaluate(() => {
  const b = window.__levi.npcs.bears.list.find((q) => q.active);
  return b ? { state: b.state, wound: b.wound } : null;
});
h = await hunt();
check(
  logged(h, /^bear wounded/) && bear?.wound > 0 && bear.state !== "killed",
  `a pistol wounds the bear and it lives (${told(r)}; bear ${JSON.stringify(bear)})`,
);
await shot(page, "bear");

// ---- 7. (huntheat) the place decides: the same shot with the same walkers around, in settled places = the police
const places = await page.evaluate(() => {
  const L = window.__levi,
    f = L.world.features,
    g = L.crime.guns;
  const out = {};
  const sq = L.world.stats.square;
  if (sq) out.square = { x: sq[0] + 6, z: sq[1] + 6 };
  const bar = f.venues
    .filter((v) => v.kind === "bar")
    .sort((a, b) => Math.hypot(a.door[0] + 1450, a.door[1] + 1800) - Math.hypot(b.door[0] + 1450, b.door[1] + 1800))[0];
  if (bar) {
    const ox = bar.door[0] - bar.x,
      oz = bar.door[1] - bar.z,
      l = Math.hypot(ox, oz) || 1;
    out.bar = { x: bar.door[0] + (ox / l) * 6, z: bar.door[1] + (oz / l) * 6 };
  }
  for (const p of f.pistes) {
    const q = p.points[Math.floor(p.points.length / 2)];
    if (q && g.place(q[0], q[1]) === "piste") {
      out.piste = { x: q[0], z: q[1] };
      break;
    }
  }
  // beside the main road, as near the village as it gets without being in it
  let best = 1e9;
  for (const rd of f.roads) {
    if (rd.kind !== "main") continue;
    for (const q of rd.points) {
      const x = q[0] + 9,
        z = q[1],
        d = sq ? Math.hypot(x - sq[0], z - sq[1]) : 0;
      if (d < best && g.place(x, z) === "road") (best = d), (out.road = { x, z });
    }
  }
  return out;
});
for (const [name, at] of Object.entries(places)) {
  await reset(at);
  await page.evaluate(() => window.__levi.hunt.licence());
  await arm("shotgun");
  const tgt = await ahead();
  const n = await walkers(tgt, BEHIND);
  r = await fire({ point: tgt }, /^$^/, 1);
  await heatOver(50);
  h = await hunt();
  check(
    n > 0 && walkersHeard(r) && r.tag === "escalate" && h.heat > 50,
    `${name}: a shot with walkers 20-45 m away still brings the police (${told(r)}; heat ${h.heat})`,
  );
  await unpin();
}
check(Object.keys(places).length === 4, `settled places found: ${Object.keys(places).join(", ")}`);

// ---- 8. (huntheat) in the woods, nobody near: no heat; a walker 3 m beside the line of fire: endangerment
await reset();
await arm("shotgun");
let tgt = await ahead();
r = await fire({ point: tgt }, /^$^/, 1);
h = await hunt();
check(r.place === "wild" && !r.danger && h.heat === 0, `woods, nobody near: no heat (${told(r)}; heat ${h.heat})`);
await reset();
await arm("rifle");
tgt = await ahead();
await walkers(tgt, [{ along: 9, side: 3 }]);
r = await fire({ point: tgt }, /^$^/, 1);
await heatOver(50);
h = await hunt();
check(
  r.place === "wild" && r.danger && r.tag === "escalate" && h.heat > 50,
  `woods, a walker 3 m beside the line of fire: reckless endangerment (${told(r)}; heat ${h.heat})`,
);
await unpin();

checkNoErrors("hunt", page, /Failed to load/);
await finish(browser);
