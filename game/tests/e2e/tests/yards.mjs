// The open-area dressing (src/world/openYards): what it placed in the running game keeps off buildings, roads,
// pistes, door ways and counter queues, bus stops, lift queues, the rental huts and the mölkky pitch; its seats are
// offered; and a player sits down at one of its picnic tables (E), is posed on the seat and stands up again (W).
// SKIP unless `yards` is on (`VITE_FLAGS=yards`). Unit checks: tests/seats-unit.mjs builds its seats.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, skipFlagOff, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await boot(page);
  if (!(await page.evaluate(() => (window.__openYards?.dressed ?? 0) > 0))) await skipFlagOff(browser, "yards");

  // ---- where everything went
  const found = await page.evaluate(() => {
    const L = window.__levi,
      w = L.world,
      f = w.features,
      it = window.__openYards.items;
    const pitch = L.minigames.molkky.site;
    const huts = window.__leviSkis?.huts ?? [];
    // props.ts placeLiftBases: the queue maze reaches this far from the bottom station
    const queue = (l) => {
      const big = l.type === "gondola" || l.type === "chair_lift";
      return (l.type === "gondola" ? 11 : big ? 7 : 2) + 1.5 + (big ? 12 : 7);
    };
    const bad = {};
    const add = (k, x, z) => {
      const l = (bad[k] ??= []);
      if (l.length < 3) l.push(`${x.toFixed(1)}, ${z.toFixed(1)}`);
      else l.push(0);
    };
    for (let i = 0; i < it.length; i += 3) {
      const x = it[i],
        z = it[i + 1];
      if (w.placement.nearBuilding(x, z, 0)) add("in a building", x, z);
      if (w.isOnRoad(x, z)) add("on a road or path", x, z);
      if (w.pisteAt(x, z)) add("on a piste", x, z);
      if (w.keepClear.hit(x, z, 0)) add("in a door way or counter queue", x, z);
      for (const s of f.busStops ?? []) if (Math.hypot(s.x - x, s.z - z) < 4) add("at a bus stop", x, z);
      for (const l of f.lifts) if (l.points.length >= 2 && Math.hypot(l.points[0][0] - x, l.points[0][1] - z) < queue(l)) add("in a lift queue", x, z);
      for (const h of huts) if (Math.hypot(h.x - x, h.z - z) < 4.5) add("at a rental hut", x, z);
      if (pitch) {
        // the pitch (molkkyPitch.ts: 2.5 m behind the line to 9 m out, 3.2 m either side) and a metre round it
        const a = (x - pitch.x) * pitch.dx + (z - pitch.z) * pitch.dz,
          c = -(x - pitch.x) * pitch.dz + (z - pitch.z) * pitch.dx;
        if (a > -3.5 && a < 10 && Math.abs(c) < 4.2) add("on the mölkky pitch", x, z);
      }
    }
    const S = window.__seats;
    let slots = 0;
    for (const s of S.list)
      if (s.key.includes(":oy"))
        for (let i = 0; i < S.slotsOf(s); i++) {
          const p = S.slotAt(s, i);
          if (S.sittable(S.slotHeight(s, w.heightAt(p.x, p.z)))) slots++;
        }
    return { items: it.length / 3, bad, slots, huts: huts.length, pitch: !!pitch, stats: { dressed: window.__openYards.dressed, ms: window.__openYards.ms } };
  });
  console.log("dressing:", JSON.stringify(found.stats), `${found.items} props, ${found.slots} seat places, ${found.huts} huts`);
  check(found.items > 3000, `the open areas are dressed (${found.items} props in ${found.stats.dressed} areas)`);
  check(found.pitch && found.huts >= 4, "the mölkky pitch and the rental huts are placed");
  for (const what of [
    "in a building",
    "on a road or path",
    "on a piste",
    "in a door way or counter queue",
    "at a bus stop",
    "in a lift queue",
    "at a rental hut",
    "on the mölkky pitch",
  ]) {
    const l = found.bad[what] ?? [];
    check(l.length === 0, `no prop ${what}${l.length ? ` (${l.length}: ${l.filter((s) => s).join("; ")})` : ""}`);
  }
  check(found.slots > 500, `its stools, picnic tables and swings are seats (${found.slots} places)`);

  // ---- sit at a picnic table near the village centre
  const seat = await page.evaluate(() => {
    const L = window.__levi,
      S = window.__seats,
      p = L.state.player;
    let best = null,
      bd = 1e9;
    for (const s of S.list) {
      if (!s.key.startsWith("y:picnicTables:oy")) continue;
      for (let i = 0; i < S.slotsOf(s); i++) {
        const q = S.slotAt(s, i);
        if (!S.sittable(S.slotHeight(s, L.world.heightAt(q.x, q.z)))) continue;
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < bd) {
          bd = d;
          best = { key: s.key, x: q.x, z: q.z, yaw: s.yaw, h: S.slotHeight(s, L.world.heightAt(q.x, q.z)) };
        }
      }
    }
    return best;
  });
  if (check(!!seat, `a picnic table of the dressing to sit at (${seat?.key})`)) {
    // the sitter faces yaw; stand in front of the slot, facing the bench
    const fx = -Math.sin(seat.yaw),
      fz = -Math.cos(seat.yaw);
    await page.evaluate(
      (a) => {
        window.__levi.commands.push({ type: "teleport", x: a.x, z: a.z, yaw: a.yaw });
        window.__levi.rig.yaw = a.yaw;
      },
      { x: seat.x + fx * 0.7, z: seat.z + fz * 0.7, yaw: seat.yaw + Math.PI },
    );
    await page.waitForTimeout(900);
    const prompt = () => page.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
    check(/Sit down/.test(await prompt()), `"Sit down" is offered at the table (${JSON.stringify(await prompt())})`);
    await page.keyboard.press("KeyE");
    const sat = await until(page, () => window.__levi.state.player.bench?.key ?? null, null, 4000);
    // standing between a table's two benches, E may take the one across the table
    check(!!sat && sat.startsWith("y:picnicTables:oy"), `E sits down at the table (${sat})`);
    check(!!(await until(page, () => window.__levi.avatar.pose.crouch > 0.25, null, 3000)), `seated pose (seat ${seat.h.toFixed(2)} m up)`);
    await shot(page, "picnic_seated");
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(250);
    await page.keyboard.up("KeyW");
    check(!!(await until(page, () => !window.__levi.state.player.bench, null, 4000)), "W stands up again");
  }
  checkNoErrors("yards", page);
} catch (e) {
  await exception(e);
}
await finish(browser);
