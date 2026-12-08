// The mölkky pitch and where its pins and mölkky end up. The pitch (the throwing line, the pins and the
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await boot(page, { query: "&date=12-20" });
  const site = await page.evaluate(() => {
    const L = window.__levi;
    const st = L.minigames.molkky.site;
    if (!st) return null;
    L.commands.push({ type: "teleport", x: st.x - st.dx * 0.35, z: st.z - st.dz * 0.35, yaw: Math.atan2(-st.dx, -st.dz) });
    L.rig.yaw = Math.atan2(-st.dx, -st.dz);
    return { x: st.x, z: st.z, dx: st.dx, dz: st.dz };
  });
  if (!check(!!site, "the mölkky pitch is placed")) throw new Error("no pitch");
  console.log(`pitch at ${site.x.toFixed(1)}, ${site.z.toFixed(1)} heading ${Math.atan2(site.dz, site.dx).toFixed(3)}`);

  await page.evaluate(() => {
    const L = window.__levi;
    const st = L.minigames.molkky.site;
    const V = L.camera.position.constructor;
    const v = new V(),
      sc = new V(),
      M = L.camera.matrixWorld.clone(),
      q = L.camera.quaternion.clone();
    const T = {
      trees: [],
      scan() {
        this.trees.length = 0;
        const forest = L.scene.getObjectByName("forest");
        forest?.updateMatrixWorld(true);
        forest?.traverse((o) => {
          if (!o.isInstancedMesh) return;
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, M);
            M.premultiply(o.matrixWorld).decompose(v, q, sc);
            if (Math.hypot(v.x - st.x, v.z - st.z) < 100) this.trees.push([v.x, v.z, 0.25 * Math.max(sc.x, sc.z)]);
          }
        });
        return this.trees.length;
      },
      along: (x, z) => (x - st.x) * st.dx + (z - st.z) * st.dz,
      across: (x, z) => -(x - st.x) * st.dz + (z - st.z) * st.dx,
      inside(x, z, r) {
        const p = new V(x, 0, z);
        if (L.world.collide(p, r)) return "a solid";
        for (const [tx, tz, tr] of this.trees) if (Math.hypot(tx - x, tz - z) < tr + r) return `a tree at ${tx.toFixed(1)}, ${tz.toFixed(1)}`;
        const poles = window.__thinSolids.list;
        for (let i = 0; i + 2 < poles.length; i += 3) if (Math.hypot(poles[i] - x, poles[i + 1] - z) < poles[i + 2] + r) return "a pole";
        if ((L.world.snowBankAt?.(x, z) ?? 0) > 0.08) return "a snow bank";
        return "";
      },
    };
    window.__molkkyT = T;
  });
  const trees = await until(page, () => window.__molkkyT.scan() > 0 && window.__molkkyT.trees.length, null, 20000);
  check(trees > 0, `the trees round the pitch are drawn (${trees} within 100 m)`);

  const clear = await page.evaluate(() => {
    const T = window.__molkkyT;
    const st = window.__levi.minigames.molkky.site;
    const bad = [];
    for (let a = -2.5; a <= 9.001; a += 0.25)
      for (let l = -3.2; l <= 3.201; l += 0.25) {
        const x = st.x + st.dx * a - st.dz * l,
          z = st.z + st.dz * a + st.dx * l;
        const what = T.inside(x, z, 0.05);
        if (what && !(what === "a solid" && a < 0)) bad.push(`${a.toFixed(2)},${l.toFixed(2)}: ${what}`);
      }
    const sign = window.__thinSolids.tagged.find((q) => q.tag === "molkkySign");
    return { bad, sign: sign ? { along: T.along(sign.x, sign.z), across: T.across(sign.x, sign.z) } : null };
  });
  check(clear.bad.length === 0, `nothing stands on the pitch (${clear.bad.length}${clear.bad.length ? `: ${clear.bad.slice(0, 4).join("; ")}` : ""})`);
  check(
    !!clear.sign && (Math.abs(clear.sign.across) > 3.2 || clear.sign.along < -2.5 || clear.sign.along > 9),
    `the mölkky sign stands outside the pitch (${clear.sign ? `${clear.sign.along.toFixed(2)} along, ${clear.sign.across.toFixed(2)} across` : "none"})`,
  );

  await page.keyboard.press("KeyE");
  check(!!(await until(page, () => window.__levi.minigames.molkky.phase === "pick", null, 8000)), "E at the line offers a game");
  await page.keyboard.press("Digit1");
  check(!!(await until(page, () => window.__levi.minigames.molkky.phase === "aim", null, 8000)), "a friendly game starts with your throw");
  await shot(page, "start");
  await page.evaluate(() => {
    const T = window.__molkkyT;
    const L = window.__levi;
    const m = L.minigames.molkky;
    T.bad = [];
    T.settled = 0;
    T.maxAlong = 0;
    T.maxAcross = 0;
    let prev = m.phase;
    const f = () => {
      const ph = m.phase;
      if (ph === "settle" && prev !== "settle") {
        T.settled++;
        for (const p of m.debugPins()) {
          const a = T.along(p.x, p.z),
            l = T.across(p.x, p.z);
          T.maxAlong = Math.max(T.maxAlong, a);
          T.maxAcross = Math.max(T.maxAcross, Math.abs(l));
          if (!p.up) T.bad.push(`pin ${p.n} not standing`);
          const what = T.inside(p.x, p.z, 0.04);
          if (what) T.bad.push(`pin ${p.n} inside ${what}`);
          if (a < 1 || a > 9 || Math.abs(l) > 3.2) T.bad.push(`pin ${p.n} off the field (${a.toFixed(2)}, ${l.toFixed(2)})`);
          if (Math.abs(p.y - L.world.heightAt(p.x, p.z)) > 0.01) T.bad.push(`pin ${p.n} not on the ground`);
        }
        const ps = m.debugPins();
        for (let i = 0; i < ps.length; i++)
          for (let j = i + 1; j < ps.length; j++)
            if (Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z) < 0.08) T.bad.push(`pins ${ps[i].n} and ${ps[j].n} inside each other`);
        const s = m.debugStick();
        const what = T.inside(s.x, s.z, 0.03);
        if (what) T.bad.push(`the mölkky inside ${what} (${T.along(s.x, s.z).toFixed(2)}, ${T.across(s.x, s.z).toFixed(2)})`);
      }
      prev = ph;
      if (!T.stop) requestAnimationFrame(f);
    };
    T.stop = false;
    f();
  });
  const THROWS = 8;
  let thrown = 0;
  for (let t = 0; t < THROWS; t++) {
    const ph = await until(
      page,
      () => ["aim", "end", "idle"].includes(window.__levi.minigames.molkky.phase) && window.__levi.minigames.molkky.phase,
      null,
      30000,
    );
    if (ph !== "aim") break;
    await page.evaluate((t) => {
      const m = window.__levi.minigames.molkky;
      m.debugScores(0, 0, 0);
      m.debugNoMisses();
      if (t % 2 === 0) {
        const T = window.__molkkyT;
        let best = null;
        for (const p of m.debugPins()) if (!best || T.along(p.x, p.z) > T.along(best.x, best.z)) best = p;
        m.debugAimAt(best.n);
      } else m.debugAim(t % 4 === 1 ? 0.6 : -0.6, 1);
    }, t);
    await page.keyboard.press("Space");
    thrown++;
    await until(page, () => window.__levi.minigames.molkky.phase !== "aim", null, 5000);
  }
  await until(page, () => ["aim", "end", "idle"].includes(window.__levi.minigames.molkky.phase), null, 30000);
  await shot(page, "after");
  const r = await page.evaluate(() => {
    const T = window.__molkkyT;
    T.stop = true;
    return { bad: T.bad, settled: T.settled, maxAlong: T.maxAlong, maxAcross: T.maxAcross };
  });
  check(thrown >= 6, `throws made (${thrown})`);
  check(r.settled >= thrown, `throws settled, the locals' included (${r.settled})`);
  console.log(`pins reached ${r.maxAlong.toFixed(2)} m from the line, ${r.maxAcross.toFixed(2)} m off the middle`);
  check(
    r.bad.length === 0,
    `every pin stands on the ground in the field, inside nothing and apart from the others, and the mölkky lies inside nothing (${r.bad.length}${r.bad.length ? `: ${[...new Set(r.bad)].slice(0, 5).join("; ")}` : ""})`,
  );
  await page.keyboard.press("Escape");
  check(!!(await until(page, () => window.__levi.minigames.molkky.phase === "idle", null, 5000)), "Esc leaves the game");
  checkNoErrors("molkky", page);
} catch (e) {
  await exception(e);
}
await finish(browser);
