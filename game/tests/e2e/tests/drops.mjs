// Dropping things for anyone to pick up, two players in one room (src/drops):
//   - A drops a rifle and a beer from the equipment wheel with real keys (hold I, arrows, G): both leave A's
//     inventory and both players see the two things on the ground
//   - B walks up to each and presses E: B owns the rifle (with its rounds) and the beer; A sees them gone
//   - A drops a shovel; A and B both press E on it at the same moment: the room gives it to exactly one of them and
//     it is gone for both
// Needs a build with DROPS_ENABLED (VITE_FLAGS=drops); skips otherwise.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, skipFlagOff, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  async function player() {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = watchErrors(await ctx.newPage());
    return boot(page, { query: "&lowgfx=1", online: true });
  }
  const [A, B] = await Promise.all([player(), player()]);
  if (!(await A.evaluate(() => !!window.__levi.drops))) await skipFlagOff(browser, "drops");
  const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
  check(seen[0] && seen[1], "A and B see each other in the room");
  check(
    (await Promise.all([A, B].map((P) => P.evaluate(() => (window.__leviNet.serverFx & 2) !== 0)))).every(Boolean),
    "the room takes drops (capability bit)",
  );

  const tp = (P, x, z, yaw) => P.evaluate(({ x, z, yaw }) => window.__levi.commands.push({ type: "teleport", x, z, yaw }), { x, z, yaw });
  const ground = (P) => P.evaluate(() => window.__levi.drops.debug());
  /**
   * `viewer` sees the other player standing at (x, z). The room judges a drop or a grab by the position it last
   * heard, so a press must wait until the new spot has gone through the room (the other client seeing it shows that).
   */
  const seenAt = (viewer, x, z) =>
    until(
      viewer,
      ({ x, z }) => {
        const r = [...window.__leviNet.remotes.map.values()][0];
        return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - z) < 0.4;
      },
      { x, z },
      10000,
    );
  const targets = (P) => P.evaluate(() => window.__leviTargets().slice(0, 3));
  // the spawn is at the hotel door, which takes E: find open snow nearby where nothing else does
  const home = await A.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
  let sp = null;
  // (40 m south-east of the hotel door was open snow when this was written: tried first)
  const tries = [[40, 1], [40, 5], ...[25, 40, 60].flatMap((r) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [r, k]))];
  for (const [r, k] of tries)
    if (!sp) {
      const c = { x: home.x + r * Math.cos((k * Math.PI) / 4), z: home.z + r * Math.sin((k * Math.PI) / 4) };
      await tp(A, c.x, c.z, 0);
      const ok = await until(
        A,
        ({ x, z }) => {
          const p = window.__levi.state.player;
          return Math.hypot(p.x - x, p.z - z) < 0.3 && !window.__levi.state.interior && p.mode === "walk" && window.__leviTargets().length === 0;
        },
        c,
        1500,
      );
      if (ok) sp = c;
    }
  if (!sp) throw new Error("no open spot near the spawn");
  console.log("open spot", sp);
  // B well away while A drops (no "Give something to …" between them)
  await tp(A, sp.x, sp.z, 0);
  await tp(B, sp.x + 12, sp.z, 0);
  await until(A, ({ x, z }) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 0.3, sp, 5000);
  check(!!(await seenAt(B, sp.x, sp.z)), "the room has A at the open spot");

  // A's kit: a rifle with rounds, a beer in hand
  await A.evaluate(() => {
    const L = window.__levi;
    L.state.stats.money = Math.max(L.state.stats.money, 3000);
    L.commands.push({ type: "carry", cmd: { a: "drop", put: true } });
    for (const op of ["buy", "ammo"]) L.commands.push({ type: "crime", cmd: { a: "gun", op, w: "rifle" } });
  });
  check(!!(await until(A, () => window.__levi.state.crime?.guns?.rifle > 0 && !!window.__levi.state.carry, null, 5000)), "A owns a rifle with rounds");
  await A.evaluate(() => {
    window.__levi.state.carry.hand = { item: "beer", sips: 3, total: 4 };
  });
  const rounds = await A.evaluate(() => window.__levi.state.crime.guns.rifle);

  /** hold I, step with Right to the slot whose label matches, check the hub shows G, press G, let go */
  const dropWith = async (P, re) => {
    await P.keyboard.down("KeyI");
    const open = await until(P, () => window.__levi.wheels.info.open === "equip", null, 5000);
    if (!open) throw new Error("the equipment wheel did not open");
    const n = (await P.evaluate(() => window.__levi.wheels.info.labels.length)) + 1;
    for (let k = 0; k < n; k++) {
      const w = await P.evaluate(() => window.__levi.wheels.info);
      if (w.sel >= 0 && re.test(w.labels[w.sel])) break;
      await P.keyboard.press("ArrowRight");
    }
    const w = await P.evaluate(() => window.__levi.wheels.info);
    const hub = await P.evaluate(() => document.querySelector(".rwheel.show .mid .k")?.textContent ?? "");
    check(w.sel >= 0 && re.test(w.labels[w.sel]) && hub === "G", `the wheel highlights ${w.labels[w.sel]} with G in the hub ("${hub}")`);
    await P.keyboard.press("KeyG");
    await P.keyboard.up("KeyI");
    return until(P, () => !window.__levi.wheels.info.open, null, 3000);
  };
  check(!!(await dropWith(A, /rifle/i)), "G closes the wheel");
  check(!!(await until(A, () => window.__levi.state.crime.guns?.rifle === undefined, null, 5000)), "the rifle left A's inventory");
  await A.evaluate(() => {
    const p = window.__levi.state.player;
    p.yaw += 1.2; // the next thing lands beside the first, not on it
  });
  await dropWith(A, /beer/i);
  check(!!(await until(A, () => !(window.__levi.state.carry.hand?.sips > 0), null, 5000)), "the beer left A's hand");
  const both = await Promise.all(
    [A, B].map((P) => until(P, () => window.__levi.drops.debug().filter((g) => !g.local).length === 2 && window.__levi.drops.debug(), null, 10000)),
  );
  console.log("A sees", JSON.stringify(both[0]));
  check(!!both[0] && !!both[1], "both players see two things on the room's ground");
  check(!!both[1] && both[1].some((g) => /rifle/i.test(g.name)) && both[1].some((g) => /beer/i.test(g.name)), "B sees a rifle and a beer");
  await shot(A, "A-dropped");

  // B picks both up with E; A steps away first
  await tp(A, sp.x - 12, sp.z, 0);
  for (const re of [/rifle/i, /beer/i]) {
    const g = (await ground(B)).find((g) => re.test(g.name));
    await tp(B, g.x + 0.6, g.z, -Math.PI / 2);
    check(!!(await seenAt(A, g.x + 0.6, g.z)), `the room has B next to the ${g.name}`);
    const tg = await until(B, () => window.__leviTargets()[0]?.id === "drops:pick", null, 5000);
    if (!tg) console.log("B's E targets", JSON.stringify(await targets(B)));
    check(!!tg, `B's E is "Pick up" next to the ${g.name}`);
    if (re.test("rifle")) await shot(B, "B-pickup-prompt");
    await B.keyboard.press("KeyE");
    check(!!(await until(B, (id) => !window.__levi.drops.debug().some((x) => x.id === id), g.id, 8000)), `the ${g.name} is gone from B's ground`);
  }
  await until(B, () => window.__levi.state.crime?.guns?.rifle !== undefined && window.__levi.state.carry?.hand?.item === "beer", null, 5000);
  const bHas = await B.evaluate(() => ({ rifle: window.__levi.state.crime?.guns?.rifle, hand: window.__levi.state.carry?.hand }));
  console.log("B has", JSON.stringify(bHas));
  check(bHas.rifle === rounds, `B owns the rifle with its ${rounds} rounds (${bHas.rifle})`);
  check(bHas.hand?.item === "beer" && bHas.hand.sips === 3, "B holds the beer, as full as A left it");
  check(!!(await until(A, () => window.__levi.drops.debug().length === 0, null, 8000)), "A sees both things gone");
  check(await A.evaluate(() => window.__levi.state.crime.guns?.rifle === undefined), "A did not get the rifle back");

  // both grab at once
  await B.evaluate(() => {
    window.__levi.state.carry.hand = null;
  });
  await tp(A, sp.x, sp.z, 0);
  await until(A, ({ x, z }) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 0.3, sp, 5000);
  check(!!(await seenAt(B, sp.x, sp.z)), "the room has A back at the open spot");
  await A.evaluate(() => window.__levi.commands.push({ type: "crime", cmd: { a: "take", w: "shovel", text: "." } }));
  check(!!(await until(A, () => window.__levi.state.crime?.weapon?.id === "shovel", null, 5000)), "A holds a shovel");
  await A.evaluate(() => window.__levi.drops.wheel.run("weapon"));
  const sh = await until(B, () => window.__levi.drops.debug().find((g) => !g.local && /shovel/i.test(g.name)) ?? false, null, 10000);
  check(!!sh, "B sees the shovel on the ground");
  check(!!(await until(A, () => window.__levi.drops.debug().some((g) => !g.local), null, 10000)), "A sees it too");
  const holds = () => Promise.all([A, B].map((P) => P.evaluate(() => window.__levi.state.crime?.weapon?.id === "shovel")));
  /**
   * Both reach for the shovel `sh`: with real E presses (each lands on its own next frame), or with both asking the
   * room at the same wall-clock moment (the presses can be a frame apart, long enough for the first answer to
   * arrive before the second asks). Exactly one ends up holding it, and it is gone for both.
   */
  const race = async (sh, keys) => {
    // each faces away from the other, the shovel between them at their feet
    await tp(A, sh.x - 0.7, sh.z, Math.PI / 2);
    await tp(B, sh.x + 0.7, sh.z, -Math.PI / 2);
    const there = await Promise.all([seenAt(B, sh.x - 0.7, sh.z), seenAt(A, sh.x + 0.7, sh.z)]);
    check(there.every(Boolean), "the room has both beside the shovel");
    const ready = await Promise.all([A, B].map((P) => until(P, () => window.__leviTargets()[0]?.id === "drops:pick", null, 5000)));
    if (!ready.every(Boolean)) console.log("E targets", JSON.stringify(await targets(A)), JSON.stringify(await targets(B)));
    check(ready.every(Boolean), "both players' E is Pick up");
    const asked0 = await Promise.all([A, B].map((P) => P.evaluate(() => window.__levi.drops.stats.asked)));
    if (keys) await Promise.all([A.keyboard.press("KeyE"), B.keyboard.press("KeyE")]);
    else {
      // each page spins to the same moment (a timer can be held back for seconds in a busy browser)
      const at = Date.now() + 300;
      const got = await Promise.all(
        [A, B].map((P) =>
          P.evaluate(
            ({ at, id }) => {
              while (Date.now() < at && Date.now() > at - 2000);
              const d = window.__levi.drops;
              const g = d.items.find((q) => q.id === id);
              if (!g) return "not on the ground";
              try {
                return d.grab(window.__levi.state, g);
              } catch (e) {
                return String(e);
              }
            },
            { at, id: sh.id },
          ),
        ),
      );
      console.log("grab calls returned", got);
    }
    const gone = await Promise.all([A, B].map((P) => until(P, (id) => !window.__levi.drops.debug().some((x) => x.id === id), sh.id, 8000)));
    check(gone.every(Boolean), "the shovel is gone from both grounds");
    // the winner's "in" lands on its next tick; then give a late second answer time to show up
    await Promise.race([A, B].map((P) => until(P, () => window.__levi.state.crime?.weapon?.id === "shovel", null, 8000)));
    await A.waitForTimeout(1500);
    const own = await holds();
    const said = await Promise.all([A, B].map((P) => P.evaluate(() => window.__levi.drops.prompt())));
    const asked = (await Promise.all([A, B].map((P) => P.evaluate(() => window.__levi.drops.stats.asked)))).map((n, k) => n - asked0[k]);
    console.log(keys ? "E keys:" : "same moment:", "owners", own, "asked", asked, "lines", said);
    check(own.filter(Boolean).length === 1, `exactly one player holds the shovel (A ${own[0]}, B ${own[1]})`);
    const loser = own[0] ? 1 : 0;
    if (!keys) check(asked[0] === 1 && asked[1] === 1, `both asked the room for it (${asked})`);
    if (asked[loser]) check(/quicker/i.test(said[loser] ?? ""), `the other is told on the prompt line ("${said[loser]}")`);
    check(
      (await Promise.all([A, B].map((P) => P.evaluate(() => window.__levi.drops.debug().length)))).every((n) => n === 0),
      "no copy left on either ground",
    );
    return own[0] ? A : B;
  };
  const winner = await race(sh, true);
  // the winner drops it again; this time both ask the room at the same moment
  await winner.evaluate(() => window.__levi.drops.wheel.run("weapon"));
  const sh2 = await until(winner === A ? B : A, () => window.__levi.drops.debug().find((g) => !g.local && /shovel/i.test(g.name)) ?? false, null, 10000);
  check(!!sh2, "the shovel is back on the ground");
  check(!!(await until(winner, () => window.__levi.drops.debug().some((g) => !g.local), null, 10000)), "both see it");
  await race(sh2, false);
  checkNoErrors("A", A);
  checkNoErrors("B", B);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
