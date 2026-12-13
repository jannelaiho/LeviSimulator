// e2e: race low
// covers: game/src/race/
// covers: game/src/ghost/model.ts
// covers: game/src/ghost/ghost.feature.ts
// shared: game/worker/room.ts
// Live races between players (src/race): one player hosts at the top of a piste, the other joins there, the host starts
// the 3-2-1, both ski down, and both see the same standings. The ghost readout stays away during the race. Then the same
// two race snowmobiles along a snowmobile track, led by the checkpoint arrow.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const fresh = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  const [A, B] = await Promise.all([boot(await fresh(), { online: true }), boot(await fresh(), { online: true })]);
  check(await until(A, () => window.__leviNet.remotes.map.size > 0, null, 30000), "the two players see each other online");
  check(await until(B, () => window.__leviNet.remotes.map.size > 0, null, 30000), "both ways");

  const course = await A.evaluate(() => {
    const c = window.__levi.race.courses.filter((k) => k.kind === "ski").sort((a, b) => a.len - b.len)[0];
    return { id: c.id, name: c.name, len: c.len, x: c.pts[0][0], z: c.pts[0][1] };
  });

  // Holds the player still on skis at a spot (the sim's own skiing is not what is under test), until unpin().
  const pin = (page, dx) =>
    page.evaluate(
      ({ x, z }) => {
        const L = window.__levi;
        L.state.stats.hasSkis = true;
        L.state.stats.hasLiftPass = true;
        window.__pin = true;
        const step = () => {
          if (!window.__pin) return;
          const p = L.state.player;
          p.x = x;
          p.z = z;
          p.y = L.world.heightAt(x, z);
          p.vx = p.vy = p.vz = 0;
          p.speed = 0;
          p.mode = "ski";
          p.grounded = true;
          requestAnimationFrame(step);
        };
        step();
      },
      { x: course.x + dx, z: course.z },
    );
  const unpin = (page) => page.evaluate(() => (window.__pin = false));

  // Skis the course at a set speed by placing the player along its line every frame; notes whether the ghost readout showed.
  const ski = (page, speed) =>
    page.evaluate(
      ({ id, speed }) =>
        new Promise((done) => {
          const L = window.__levi;
          const c = L.race.courses.find((k) => k.id === id);
          const p = L.state.player;
          let s = 0;
          let ghost = false;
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
            if (document.querySelector(".ghost-plate.on")) ghost = true;
            if (s >= c.len) return done({ ghost });
            requestAnimationFrame(step);
          };
          step();
        }),
      { id: course.id, speed },
    );

  const plate = (page) => page.evaluate(() => (document.querySelector(".race-plate.on")?.innerText ?? "").replace(/\s+/g, " "));
  const phase = (page) => page.evaluate(() => window.__levi.race.book.race?.phase ?? null);

  await pin(A, 0);
  await pin(B, 4);
  check(await until(A, () => /^Host a race down/.test(window.__levi.race.label() ?? ""), null, 10000), `at the top of ${course.name}, E offers to host a race`);
  check(await until(A, () => /Host a race down/.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 5000), "and the prompt line says so");
  check(await A.evaluate(() => window.__levi.race.act()), "hosting");
  check(await until(A, () => /1\/6/.test(document.querySelector(".race-plate.on")?.innerText ?? ""), null, 5000), "the host's plate shows the race gathering");
  check(await until(B, () => /^Join .*'s race down/.test(window.__levi.race.label() ?? ""), null, 15000), "the other player at the start is offered to join");
  check(await B.evaluate(() => window.__levi.race.act()), "joining");
  check(await until(A, () => /^Start the race \(2 racers\)/.test(window.__levi.race.label() ?? ""), null, 10000), "the host can start once someone is in");
  check(await until(B, () => /2\/6/.test(document.querySelector(".race-plate.on")?.innerText ?? ""), null, 10000), "the joiner sees the race with two racers");
  await shot(B, "gathering");
  check(await A.evaluate(() => window.__levi.race.act()), "starting");
  check(await until(B, () => window.__levi.race.book.race?.phase === "count", null, 10000), "the joiner counts down too");
  const count = await plate(B);
  check(/^[123]\b/.test(count), `the plate counts down (${count})`);
  check(await until(A, () => window.__levi.race.book.race?.phase === "run", null, 8000), "GO for the host");
  check(await until(B, () => window.__levi.race.book.race?.phase === "run", null, 8000), "GO for the joiner");
  await Promise.all([unpin(A), unpin(B)]);

  const [ra, rb] = await Promise.all([ski(A, 40), ski(B, 28)]);
  check(!ra.ghost && !rb.ghost, "no ghost readout during the race");
  check(await until(A, () => window.__levi.race.book.race?.phase === "over", null, 20000), "the race is over for the host");
  check(await until(B, () => window.__levi.race.book.race?.phase === "over", null, 20000), "and for the joiner");
  const pa = await plate(A);
  const pb = await plate(B);
  check(/^1st/.test(pa) && /^2nd/.test(pb), `the faster racer is 1st and the other 2nd (${pa} | ${pb})`);
  const times = await Promise.all([A, B].map((P) => P.evaluate(() => window.__levi.race.book.race.racers.map((q) => q.time))));
  const want = course.len / 40;
  check(times[0][0] !== null && Math.abs(times[0][0] - want) < 2.5, `the host's time is about ${want.toFixed(1)} s (${times[0][0]})`);
  check(JSON.stringify(times[0]) === JSON.stringify(times[1]), `both players see the same times (${JSON.stringify(times[0])})`);
  await shot(B, "standings");
  check((await phase(A)) === "over", "the standings stay up");

  // the vehicle race: leave the standings, sit on snowmobiles at the start of the shortest snowmobile route
  for (const P of [A, B])
    check(await P.evaluate(() => /^Leave the race/.test(window.__levi.race.label() ?? "") && window.__levi.race.act()), "leaving the finished race");
  // the result is kept: the settings panel's day card counts the race, and Kunniataulu lists it
  await A.click(".snd-btn");
  await A.click(".recap-open");
  check(
    await until(
      A,
      () => /race/i.test(document.querySelector(".recap.show")?.innerText ?? "") && /1st of 2/.test(document.querySelector(".recap.show")?.innerText ?? ""),
      null,
      5000,
    ),
    "the day card has the race: 1st of 2 for the winner",
  );
  await shot(A, "recap-race");
  await A.keyboard.press("Escape");
  if (await A.evaluate(() => document.querySelector(".snd-panel")?.classList.contains("show"))) await A.click(".snd-btn");
  await B.evaluate(() => window.__levi.phone.open("scores"));
  await B.click('button[data-extra]:has-text("Race results")', { timeout: 10000 });
  check(
    await until(
      B,
      (n) => /2nd of 2/.test(document.querySelector(".sc-b")?.innerText ?? "") && (document.querySelector(".sc-b")?.innerText ?? "").includes(n),
      course.name,
      5000,
    ),
    "Kunniataulu's race results page shows B's 2nd place on the course",
  );
  await shot(B, "race-results");
  await B.evaluate(() => window.__levi.phone.close?.());

  const route = await A.evaluate(() => {
    const c = window.__levi.race.courses.filter((k) => k.kind === "snowmobile").sort((a, b) => a.len - b.len)[0];
    return { id: c.id, len: c.len, x: c.pts[0][0], z: c.pts[0][1] };
  });
  // Places the player's snowmobile (and so the player) along the route every frame: `speed` 0 holds it at the start.
  const ride = (page, dx, speed) =>
    page.evaluate(
      ({ id, dx, speed }) =>
        new Promise((done) => {
          const L = window.__levi;
          const c = L.race.courses.find((k) => k.id === id);
          const p = L.state.player;
          if (p.mode !== "drive") {
            // a snowmobile is boarded from skis, a few metres from where it is asked for
            p.x = c.pts[0][0] + dx;
            p.z = c.pts[0][1];
            p.y = L.world.heightAt(p.x, p.z);
            p.vx = p.vy = p.vz = p.speed = 0;
            p.mode = "ski";
            L.commands.push({ type: "drive", cmd: { a: "enterNpc", kind: "snowmobile", x: p.x, z: p.z, yaw: 0, color: "#d12a2a" } });
          }
          window.__ride = (window.__ride ?? 0) + 1;
          const me = window.__ride;
          let s = 0;
          let last = performance.now();
          const at = (d) => {
            let i = 0;
            while (i < c.cum.length - 2 && c.cum[i + 1] < d) i++;
            const k = Math.min(1, Math.max(0, (d - c.cum[i]) / (c.cum[i + 1] - c.cum[i])));
            return [c.pts[i][0] + (c.pts[i + 1][0] - c.pts[i][0]) * k, c.pts[i][1] + (c.pts[i + 1][1] - c.pts[i][1]) * k];
          };
          const step = () => {
            if (window.__ride !== me) return done(null);
            const now = performance.now();
            s += speed * Math.min(0.1, (now - last) / 1000);
            last = now;
            const [x, z] = at(s);
            const [x2, z2] = at(s + 3);
            const yaw = Math.atan2(-(x2 - x), -(z2 - z));
            const d = L.state.drive;
            const v = d?.vehicles.find((q) => q.id === d.current);
            for (const o of v ? [v, p] : [p]) {
              o.x = x + (speed ? 0 : dx);
              o.z = z;
              o.y = L.world.heightAt(o.x, o.z);
              o.yaw = yaw;
              o.vx = o.vz = 0;
            }
            if (v) v.speed = speed;
            if (speed && s >= c.len) return done(true);
            requestAnimationFrame(step);
          };
          step();
        }),
      { id: route.id, dx, speed },
    );
  ride(A, 0, 0);
  ride(B, 4, 0);
  check(await until(A, () => window.__levi.state.player.mode === "drive", null, 5000), "on a snowmobile");
  check(
    await until(A, () => /^Host a snowmobile race/.test(window.__levi.race.label() ?? ""), null, 10000),
    "at a snowmobile track's end, E offers to host a snowmobile race",
  );
  // at the wheel a tap of E is "Get out": the race is on Hold E there, and the prompt line says so
  const line = () => A.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
  const offered = await until(A, () => /Hold E:? Host a snowmobile race/i.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 5000);
  check(offered, `the prompt line offers the race on Hold E (${await line()})`);
  const key = (page, type) => page.evaluate((type) => window.dispatchEvent(new KeyboardEvent(type, { code: "KeyE", key: "e", bubbles: true })), type);
  const holdE = async (page) => {
    await key(page, "keydown");
    await page.waitForTimeout(900);
    await key(page, "keyup");
  };
  // a tap of E at the wheel still gets out, even with a race on offer; then back on the snowmobile
  await A.evaluate(() => {
    for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { code: "KeyE", key: "e", bubbles: true }));
  });
  check(await until(A, () => window.__levi.state.player.mode !== "drive", null, 5000), "a tap of E at the wheel still gets out");
  ride(A, 0, 0);
  check(
    await until(A, () => /Hold E:? Host a snowmobile race/i.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 10000),
    "back on, the race is offered again",
  );
  await holdE(A);
  check(
    await until(A, () => window.__levi.race.book.race?.phase === "gather" && window.__levi.state.player.mode === "drive", null, 5000),
    "Hold E hosts the snowmobile race, still on the snowmobile",
  );
  check(await until(B, () => /^Join .*'s snowmobile race/.test(window.__levi.race.label() ?? ""), null, 15000), "the other rider is offered to join");
  // the host only takes a joiner it sees at the start, so wait for the rider's position to arrive there
  check(
    await until(A, ({ x, z }) => [...window.__leviNet.remotes.map.values()].some((q) => q.cur && Math.hypot(q.cur.x - x, q.cur.z - z) < 30), route, 15000),
    "the host sees the other rider at the start",
  );
  await holdE(B);
  check(await until(B, () => !!window.__levi.race.book.race && window.__levi.state.player.mode === "drive", null, 5000), "Hold E joins it");
  check(await until(A, () => /^Start the race \(2 racers\)/.test(window.__levi.race.label() ?? ""), null, 10000), "the host can start");
  await holdE(A);
  check(await until(A, () => window.__levi.race.book.race?.phase !== "gather" && window.__levi.state.player.mode === "drive", null, 5000), "Hold E starts it");
  check(await until(A, () => window.__levi.race.book.race?.phase === "run", null, 8000), "GO for the host");
  check(await until(B, () => window.__levi.race.book.race?.phase === "run", null, 8000), "GO for the joiner");
  const fast = ride(A, 0, 45);
  const slow = ride(B, 0, 30);
  check(await until(B, () => /km to go/.test(document.querySelector(".race-plate.on")?.innerText ?? ""), null, 5000), "the plate says how far is left");
  check(await until(B, () => /Checkpoint|Finish/.test(window.__levi.events?.raceTarget?.text ?? ""), null, 5000), "the waypoint leads to the next checkpoint");
  await shot(B, "snowmobile-race");
  await Promise.all([fast, slow]);
  check(await until(B, () => window.__levi.race.book.race?.phase === "over", null, 20000), "the snowmobile race is over");
  const sa = await plate(A);
  const sb = await plate(B);
  check(/^1st/.test(sa) && /^2nd/.test(sb), `the faster rider wins (${sa} | ${sb})`);
  check(await B.evaluate(() => window.__levi.events?.raceTarget == null), "the waypoint is gone after the finish");

  checkNoErrors("host", A);
  checkNoErrors("joiner", B);
} catch (e) {
  await exception(e);
}
await finish(browser);
