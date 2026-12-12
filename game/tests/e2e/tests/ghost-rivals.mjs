// Racing other players' ghosts (src/ghost/rivals.ts, worker/scores.ts /ghost): a best run is uploaded, a second player
// sees it in the Kunniataulu "Piste ghosts" page, picks it, and the next run from the top races it with its owner's name.
// The server refuses runs that are not plausible.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, skipFlagOff, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const fresh = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  const A = await boot(await fresh(), { query: "scoretest", online: true });
  if (!(await A.evaluate(() => !!window.__levi.ghost && !!window.__leviScores))) await skipFlagOff(browser, "ghost_races");
  const B = await boot(await fresh(), { query: "scoretest", online: true });

  const course = await A.evaluate(() => {
    const c = [...window.__levi.ghost.courses].sort((a, b) => a.len - b.len)[0];
    return { id: c.id, name: c.name };
  });

  // Skis the course at a set speed by placing the player along its line every frame (the sim's own skiing is not what is under test).
  // Skis the course at a set speed by placing the player along its line every frame (the sim's own skiing is not what is under test).
  const ski = (page, id, speed) =>
    page.evaluate(
      ({ id, speed }) =>
        new Promise((done) => {
          const L = window.__levi;
          const c = L.ghost.courses.find((k) => k.id === id);
          const p = L.state.player;
          let s = 0;
          const seen = { ahead: false, behind: false };
          let last = performance.now();
          const at = (d) => {
            let i = 0;
            while (i < c.cum.length - 2 && c.cum[i + 1] < d) i++;
            const k = Math.min(1, Math.max(0, (d - c.cum[i]) / (c.cum[i + 1] - c.cum[i])));
            return [c.pts[i][0] + (c.pts[i + 1][0] - c.pts[i][0]) * k, c.pts[i][1] + (c.pts[i + 1][1] - c.pts[i][1]) * k];
          };
          const step = () => {
            const now = performance.now();
            s += speed * Math.min(0.1, (now - last) / 1000);
            last = now;
            const [x, z] = at(s);
            const [x2, z2] = at(s + 3);
            p.x = x;
            p.z = z;
            p.y = L.world.heightAt(x, z);
            p.yaw = Math.atan2(-(x2 - x), -(z2 - z));
            p.vx = -Math.sin(p.yaw) * speed;
            p.vz = -Math.cos(p.yaw) * speed;
            p.vy = 0;
            p.mode = "ski";
            p.speed = speed;
            p.grounded = true;
            const gap = document.querySelector(".ghost-plate b")?.innerText ?? "";
            if (/^\u2212/.test(gap)) seen.ahead = true;
            if (/^\+/.test(gap)) seen.behind = true;
            if (s >= c.len) return done(seen);
            requestAnimationFrame(step);
          };
          step();
        }),
      { id, speed },
    );

  for (const p of [A, B])
    await p.evaluate(() => {
      const st = window.__levi.state.stats;
      st.hasSkis = true;
      st.hasLiftPass = true;
    });
  const table = (page) =>
    page.evaluate(async (id) => {
      const key = JSON.parse(localStorage.getItem("levisim.scores.v1")).key;
      const c = window.__leviProfiles.playing.id;
      const r = await fetch(`/api/scores/ghost?p=${id}&c=${c}`, { headers: { "x-score-key": key } });
      return r.json();
    }, course.id);

  await ski(A, course.id, 35);
  check(await until(A, async (id) => !!window.__levi.ghost.book()[id], course.id, 5000), "A's run is saved on the device");
  await A.waitForTimeout(500);
  const ta = await (async () => {
    for (let i = 0; i < 40; i++) {
      const t = await table(A);
      if (t.rows?.some((r) => r[4] === 1)) return t;
      await A.waitForTimeout(250);
    }
    return { rows: [] };
  })();
  check(
    ta.rows.some((r) => r[4] === 1),
    "A's best run reached the server and is A's own row",
  );
  const aSecs = ta.rows.find((r) => r[4] === 1)?.[2];

  await ski(B, course.id, 25);
  const tb = await (async () => {
    for (let i = 0; i < 40; i++) {
      const t = await table(B);
      if (t.rows?.some((r) => r[4] === 1)) return t;
      await B.waitForTimeout(250);
    }
    return { rows: [] };
  })();
  check(tb.rows[0]?.[4] === 0 && tb.rows[0][2] < (tb.rows.find((r) => r[4] === 1)?.[2] ?? 0), "B sees a faster run ahead of B's own slower one");
  const aNick = tb.rows[0]?.[1];

  // the picker in the phone app
  await B.evaluate(() => window.__levi.phone.open("scores"));
  await B.click("button[data-extra]", { timeout: 10000 });
  const pname = course.name || "Piste";
  check(await until(B, (n) => [...document.querySelectorAll(".sc-b")].some((b) => b.innerText.includes(n)), pname, 8000), "the piste list shows");
  await B.click(`.sc-b:has-text("${pname}")`);
  check(
    await until(B, (n) => [...document.querySelectorAll(".sc-b")].some((b) => b.innerText.includes(n)), aNick, 8000),
    "the piste's table shows the other player",
  );
  check(
    await B.evaluate(() => [...document.querySelectorAll(".sc-b small")].some((s) => /just ahead of you/.test(s.innerText))),
    "the run just ahead of B is marked",
  );
  await shot(B, "picker");
  await B.click(`.sc-b:has-text("${aNick}")`);
  check(await until(B, (id) => !!window.__levi.ghost.rival(id), course.id, 8000), "picking A's run makes it B's ghost");
  await B.evaluate(() => window.__levi.phone.close?.());

  // the next descent races A: the plate names A and B is behind
  const race = ski(B, course.id, 20);
  await B.waitForTimeout(2500);
  check(await until(B, (n) => (document.querySelector(".ghost-plate")?.innerText ?? "").includes("vs " + n), aNick, 5000), "the plate names the rival");
  check((await race).behind, "B is behind A's ghost");

  // back to B's own best
  await B.evaluate(() => window.__levi.phone.open("scores"));
  await B.click("button[data-extra]");
  await B.click(`.sc-b:has-text("${pname}")`);
  await B.click('.sc-b:has-text("(you)")');
  check(await until(B, (id) => !window.__levi.ghost.rival(id), course.id, 5000), "picking your own best clears the rival");

  // the server refuses a teleport and an oversized body
  const bad = await B.evaluate(
    async ({ id }) => {
      const key = JSON.parse(localStorage.getItem("levisim.scores.v1")).key;
      const c = window.__leviProfiles.playing.id;
      const send = async (body) =>
        (await fetch(`/api/scores/ghost?c=${c}`, { method: "POST", headers: { "x-score-key": key, "content-type": "application/json" }, body })).status;
      const n = 120;
      const d = [];
      for (let i = 0; i < n; i++) d.push(i % 2 ? 4000 : 0, 0, 0, i * 5, 0, 0);
      const packed = [];
      const prev = [0, 0, 0, 0, 0, 0];
      d.forEach((v, i) => {
        packed.push((v - prev[i % 6]).toString(36));
        prev[i % 6] = v;
      });
      return {
        jump: await send(JSON.stringify({ p: id, t: 29.75, r: packed.join(","), nick: "X" })),
        big: await send(JSON.stringify({ p: id, t: 30, r: "1,".repeat(70000) })),
      };
    },
    { id: course.id },
  );
  check(bad.jump === 400, "a run that teleports is refused");
  check(bad.big === 413 || bad.big === 400, "an oversized run is refused");
  check(typeof aSecs === "number", "the table carries the run's seconds");

  checkNoErrors("ghost-rivals A", A);
  // the two deliberately bad uploads are logged by the browser as failed loads
  checkNoErrors("ghost-rivals B", B, /status of 4(00|13)/);
} catch (e) {
  await exception(e);
}
await finish(browser);
