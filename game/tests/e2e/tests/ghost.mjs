// Ghost races (src/ghost): skiing a long downhill piste top to bottom saves the run, the next run is raced against a
// ghost of it with the gap shown, and only a faster run replaces it.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, skipFlagOff, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page);
if (!(await page.evaluate(() => !!window.__levi.ghost))) await skipFlagOff(browser, "ghost_races");

const course = await page.evaluate(() => {
  const cs = window.__levi.ghost.courses;
  const c = [...cs].sort((a, b) => a.len - b.len)[0];
  return c ? { id: c.id, name: c.name, len: c.len } : null;
});
check(!!course, "the village has a downhill piste long and steep enough to race");

// Skis the course at a set speed by placing the player along its line every frame (the sim's own skiing is not what is under test).
const ski = (id, speed) =>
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

await page.evaluate(() => {
  const st = window.__levi.state.stats;
  st.hasSkis = true;
  st.hasLiftPass = true;
});

const book = () => page.evaluate((id) => window.__levi.ghost.book()[id]?.time ?? null, course.id);
const plate = () => page.evaluate(() => document.querySelector(".ghost-plate")?.innerText ?? "");

const first = ski(course.id, 40);
await page.waitForTimeout(1500);
await first;
check(await until(page, (id) => !!window.__levi.ghost.book()[id], course.id, 5000), "the first run down is saved");
const t1 = await book();
check(await until(page, () => /first run saved/.test(document.querySelector(".ghost-plate")?.innerText ?? ""), null, 3000), "the finish says it was saved");
await shot(page, "first-run");

// a second, slower run: the ghost is out there and the gap is behind it
const slow = ski(course.id, 25);
await page.waitForTimeout(6000);
await shot(page, "behind-ghost");
check((await slow).behind, "a slower run is behind the ghost (+)");
check((await book()) === t1, "a slower run does not replace the best");

// a faster one: ahead of the ghost and it takes over
const fast = await ski(course.id, 60);
check(fast.ahead, "a faster run is ahead of the ghost (\u2212)");
check((await book()) < t1, "a faster run is kept as the new best");
check(/new best/.test(await plate()), "the finish says new best");

// walking off the piste ends the run without saving anything
await page.evaluate(() => {
  const p = window.__levi.state.player;
  p.mode = "walk";
  p.speed = 0;
});
check(await until(page, () => window.__levi.ghost.active() === null, null, 4000), "a run ends when the skis come off");

checkNoErrors("ghost", page);
await browser.close();
finish();
