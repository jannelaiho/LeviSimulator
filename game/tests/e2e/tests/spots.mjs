// (spots) Where things are used: a lift is boarded from its entrance zone in front of the bottom station and not
// from beside the station; the front of every outdoor machine, brochure rack, kiosk, stand, shack and bar counter
// is open ground a player can stand on, with everything placed by rule (the season's decorations included) in place.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, watchErrors, checkNoErrors, boot } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const A = watchErrors(await ctx.newPage());
  await boot(A, { query: "&lowgfx=1" });
  const tp = (x, z, yaw) =>
    A.evaluate(
      (a) => {
        window.__levi.commands.push({ type: "teleport", ...a });
        window.__levi.rig.yaw = a.yaw;
      },
      { x, z, yaw },
    );
  const prompt = () => A.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
  /** is the lift among what E could do here (a skier in the queue can outrank it on the prompt) */
  const liftOffered = () => A.evaluate(() => window.__leviTargets().some((t) => t.id === "lift"));

  // ---- a lift: E in the entrance zone boards it; nothing from beside the station
  const lift = await A.evaluate(() => {
    const ls = window.__levi.world.features.lifts.filter((l) => l.type === "chair_lift" && l.points.length >= 2);
    const l = ls.find((q) => window.__levi.spots.get(`lift:${q.id}`)) ?? ls[0];
    const at = (d) => window.__levi.spots.stand(`lift:${l.id}`, d);
    return { id: l.id, name: l.name, points: l.points.slice(0, 2), stands: [at(4), at(2), at(7), at(10)] };
  });
  check(lift.stands.every(Boolean), `the lift ${lift.name} has an entrance zone`);
  await A.evaluate(() => {
    window.__levi.state.stats.hasLiftPass = true;
  });
  // from 9 m beside the station, facing it
  const [[bx, bz], [cx, cz]] = lift.points;
  const ul = Math.hypot(cx - bx, cz - bz);
  const sx = bx + (-(cz - bz) / ul) * 9,
    sz = bz + ((cx - bx) / ul) * 9;
  await tp(sx, sz, Math.atan2(-(bx - sx), -(bz - sz)));
  await A.waitForTimeout(800);
  const beside = await prompt();
  check(!/Ride/.test(beside) && !(await liftOffered()), `9 m beside the station: no lift offered (${JSON.stringify(beside)})`);
  await A.keyboard.press("KeyE");
  await A.waitForTimeout(800);
  check((await A.evaluate(() => window.__levi.state.player.mode)) !== "lift", "and E there does not board it");
  // in the queue, facing the station: offered everywhere along it; E boards where nothing nearer outranks it
  let offered = 0,
    atGate = "";
  for (const st of lift.stands) {
    await tp(st.x, st.z, st.yaw);
    await A.waitForTimeout(800);
    if (await liftOffered()) offered++;
    const pr = await prompt();
    if (!atGate && /Ride/.test(pr)) atGate = pr;
    if (atGate) break;
  }
  check(offered > 0 && !!atGate, `in the entrance zone: the lift is offered (${JSON.stringify(atGate)})`);
  await A.keyboard.press("KeyE");
  const riding = await until(A, () => window.__levi.state.player.mode === "lift", null, 6000);
  check(!!riding, "E there boards the lift");

  // ---- the front of every outdoor thing used from one side is ground a player can stand on
  const free = await A.evaluate(() => {
    const L = window.__levi,
      W = L.world,
      taken = L.spots.taken();
    const targets = L.spots
      .all()
      .filter(
        (s) =>
          !s.room &&
          (s.kind === "machine" || s.kind === "kiosk" || s.kind === "stand" || s.kind === "shack" || (s.kind === "board" && /^(rack|hunt):/.test(s.ref))),
      )
      .map((s) => ({ ...s }));
    // the outdoor bar counters: every bar's bartender post (src/npc/pedestrians.ts makeGroup, the same for any hour)
    const peds = L.npcs.pedestrians;
    W.features.venues.forEach((v, vi) => {
      if (v.kind !== "bar") return;
      const b = peds.makeGroup(`bartender:${vi}:0:0`, 14).find((q) => q.role === "bartender");
      if (b) targets.push({ ...L.spots.outdoorBar(b.hx, b.hz, b.hyaw), name: `${v.name} outdoor bar` });
    });
    const inZone = (s, x, z) => {
      const dx = x - s.x,
        dz = z - s.z;
      const a = dx * s.nx + dz * s.nz,
        c = Math.abs(-dx * s.nz + dz * s.nx);
      return a >= -s.back && a <= s.depth && c <= s.half;
    };
    /** standable: no solid pushes a walker, no placed thing keeps the ground (one standing behind the face is the thing itself), not a cliff */
    const stand = (s, x, z) => {
      const y = W.heightAt(x, z);
      const p = { x, y, z };
      if (W.collide(p, 0.3, y)) return false;
      for (let i = 0; i + 2 < taken.length; i += 3) {
        const tx = taken[i],
          tz = taken[i + 1];
        if ((tx - s.x) * s.nx + (tz - s.z) * s.nz < 0) continue;
        if (Math.hypot(tx - x, tz - z) < taken[i + 2]) return false;
      }
      return Math.abs(W.heightAt(x + 0.5, z) - W.heightAt(x - 0.5, z)) < 0.6 && Math.abs(W.heightAt(x, z + 0.5) - W.heightAt(x, z - 0.5)) < 0.6;
    };
    const bad = [],
      kinds = {};
    let first = null;
    for (const s of targets) {
      kinds[s.kind] = (kinds[s.kind] ?? 0) + 1;
      let at = null;
      for (const d of [0.6, 1.0, 1.4])
        for (const k of [0, -0.5, 0.5, -0.9, 0.9]) {
          const x = s.x + s.nx * d - s.nz * k * s.half,
            z = s.z + s.nz * d + s.nx * k * s.half;
          if (!at && inZone(s, x, z) && stand(s, x, z)) at = [x, z];
        }
      if (!at) bad.push(s.name);
      else if (!first && s.kind === "machine") first = { x: at[0], z: at[1], yaw: Math.atan2(s.nx, s.nz), s };
    }
    return { n: targets.length, kinds, bad, first };
  });
  console.log("fronts:", JSON.stringify(free.kinds));
  check(
    (free.kinds.machine ?? 0) >= 4 &&
      (free.kinds.board ?? 0) >= 1 &&
      free.kinds.kiosk === 1 &&
      free.kinds.stand === 1 &&
      free.kinds.shack === 1 &&
      (free.kinds.counter ?? 0) >= 2,
    `machines, racks, the tours kiosk, the fireworks stand, the ice-fishing hut and the outdoor bars found (${free.n})`,
  );
  check(free.bad.length === 0, `every one has open ground in front${free.bad.length ? `: not ${free.bad.join(", ")}` : ""}`);
  // and a walker put there stays there
  if (free.first) {
    await tp(free.first.x, free.first.z, free.first.yaw);
    await A.waitForTimeout(800);
    const p = await A.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
    check(Math.hypot(p.x - free.first.x, p.z - free.first.z) < 0.3, `standing in front of ${free.first.s.name}: not pushed away`);
  }

  checkNoErrors("spots", A);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
