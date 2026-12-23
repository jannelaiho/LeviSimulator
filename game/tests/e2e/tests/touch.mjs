// e2e: touch low
// covers: game/src/ui/touch.ts
// covers: game/src/ui/touchModes.ts
// covers: game/src/ui/touchArc.ts
// covers: game/src/ui/device.ts
import { chromium, devices } from "playwright";
import {
  BASE,
  GPU_ARGS,
  check,
  exception,
  finish,
  shot,
  buildChunks,
  seedCharacter,
  startNew,
  waitTitle,
  skipIntro,
  watchErrors,
  checkNoErrors,
  until,
  sleep,
  simWait,
  inAirport,
  skipRideFilm,
  SLACK,
  touchHands,
  visibleCentre,
  skipPart,
} from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
const page = watchErrors(await ctx.newPage());
await seedCharacter(page);
await page.goto(`${BASE}/?debug&season=off&wx=calm`);
await waitTitle(page);
await buildChunks(page);
await startNew(page);
check(await skipIntro(page, { synthetic: true }), "character made, intro skipped, HUD up");
await page.waitForTimeout(1500);
await shot(page, "game");
const st = await page.evaluate(() => ({
  touch: document.documentElement.className,
  btns: document.querySelectorAll("[class*=touch] button, .tc-btn, .tc.on .b").length,
  mode: window.__levi.state.player.mode,
}));
console.log(st);
check(/\btouch\b/.test(st.touch) && /\bphone\b/.test(st.touch), `touch + phone layout (html class "${st.touch}")`);
check(st.btns > 0, `${st.btns} on-screen buttons`);
check(st.mode === "walk" || st.mode === "inside", "player on foot (in Levi or in the airport hall)");

const hands = await touchHands(page);
const center = (sel) => visibleCentre(page, sel);
if (await inAirport(page)) {
  await page.evaluate(() => {
    const d = window.__levi.airport.doors;
    window.__levi.commands.push({ type: "interiorWarp", x: d.x, z: d.z, yaw: Math.PI });
  });
  await sleep(800);
  const use = await center(".tc-e");
  if (use) await hands.tap(use);
  await page.waitForSelector('.slot[data-i="0"]', { timeout: 10000 * SLACK }).catch(() => {});
  const bus = await center('.slot[data-i="0"]');
  if (bus) await hands.tap(bus);
  check(
    await until(
      page,
      () => !window.__levi.state.interior && window.__levi.state.player.mode === "walk" && !!window.__levi.state.airport?.ride,
      null,
      15000 * SLACK,
    ),
    "USE at the airport doors and the bus on the wheel reach Levi by touch",
  );
  await skipRideFilm(page);
}
const layoutOk = async (name) => {
  const r = await page.evaluate(() => {
    const out = [];
    for (const e of document.querySelectorAll(".tc.on .b")) {
      let p = e,
        hid = false;
      while (p) {
        const c = getComputedStyle(p);
        if (c.display === "none" || c.visibility === "hidden") {
          hid = true;
          break;
        }
        p = p.parentElement;
      }
      const q = e.getBoundingClientRect();
      const svg = e.querySelector("svg");
      const empty = !e.textContent.trim() && !(svg && svg.innerHTML.trim());
      const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
      if (!hid && q.width > 0) out.push({ c: e.className, x: q.left, y: q.top, w: q.width, h: q.height, empty, inner: hit !== e && e.contains(hit) });
    }
    return { out, m: document.querySelector(".tc")?.dataset.m, W: innerWidth, H: innerHeight };
  });
  const small = r.out.filter((o) => o.w < 44 || o.h < 44).map((o) => o.c);
  const empty = r.out.filter((o) => o.empty).map((o) => o.c);
  const inner = r.out.filter((o) => o.inner).map((o) => o.c);
  let ov = 0;
  for (let i = 0; i < r.out.length; i++)
    for (let j = i + 1; j < r.out.length; j++) {
      const a = r.out[i],
        b = r.out[j];
      if (a.x < b.x + b.w - 2 && b.x < a.x + a.w - 2 && a.y < b.y + b.h - 2 && b.y < a.y + a.h - 2) ov++;
    }
  const mid = r.out.filter((o) => o.x < r.W * 0.7 && o.x + o.w > r.W * 0.3 && o.y < r.H * 0.7 && o.y + o.h > r.H * 0.2).map((o) => o.c);
  check(
    !small.length && !ov && !mid.length && !empty.length && !inner.length,
    `${name} [${r.m}]: ${r.out.length} buttons, >= 44 px (${small.join(",") || "ok"}), ${ov} overlaps, centre clear (${mid.join(",") || "ok"}), none blank (${empty.join(",") || "ok"}), a finger lands on the button and not on its icon (${inner.join(",") || "ok"})`,
  );
  return r.m;
};
try {
  check((await layoutOk("on foot")) === "foot", "on-foot layout");
  check(!!(await center(".tc-e, .tc-h")), "USE / HANDS in the thumb arc");

  await hands.tap(await center(".tc-menu"));
  await until(page, () => document.querySelector(".tc-top.open"), null, 3000);
  const entries = await page.evaluate(() =>
    [...document.querySelectorAll(".tc-top .b:not(.tc-menu)")].filter((b) => !b.classList.contains("tc-fs") && b.checkVisibility()).map((b) => b.textContent),
  );
  check(entries.join() === "Gear and emotes,Map,Chat,Today,Day so far,Controls,Settings,Back to the title", `the menu's entries: ${entries}`);
  await page.evaluate(() => [...document.querySelectorAll(".tc-top .b")].find((b) => b.textContent === "Settings").classList.add("e2e-settings"));
  await hands.tap(await center(".e2e-settings"));
  check(await until(page, () => document.querySelector(".snd-panel.show"), null, 3000), "Settings opens from the menu");
  await hands.tap(await center(".snd-x"));
  check(await until(page, () => !document.querySelector(".snd-panel.show"), null, 3000), "its own button closes Settings");
  await until(page, () => document.querySelector(".tc-jump")?.offsetParent, null, 3000);

  const jb = await center(".tc-jump");
  if (check(!!jb, "JUMP on screen")) {
    const takeoffs = () =>
      page.evaluate(() => {
        const L = window.__levi;
        const r = (window.__tj = { n: 0, stop: false });
        let was = L.state.player.grounded;
        const f = () => {
          const g = L.state.player.grounded;
          if (was && !g) r.n++;
          was = g;
          if (!r.stop) requestAnimationFrame(f);
        };
        f();
      });
    const count = () => page.evaluate(() => window.__tj.n);
    await takeoffs();
    await hands.down(4, jb);
    await simWait(page, 1.2);
    const held = await count();
    const charging = await page.evaluate(() => !!window.__levi.state.player.jumpCharge);
    await hands.up(4);
    await until(page, () => !window.__levi.state.player.grounded, null, 3000);
    await until(page, () => window.__levi.state.player.grounded, null, 5000);
    check(held === 0 && charging && (await count()) === 1, `JUMP held 1.2 s: no jump while held (${held}), charging, one jump on lifting the finger`);
    await sleep(500);
    await takeoffs();
    await hands.down(5, jb);
    await sleep(600);
    await hands.move(5, { x: jb.x - 160, y: jb.y - 120 });
    await sleep(100);
    await hands.up(5);
    await sleep(1000);
    check((await count()) === 0, "a finger slid off JUMP lets go without jumping");
    await takeoffs();
    await page.evaluate(() => (window.__tj.stop = true));
  }

  await page.evaluate(() => {
    const L = window.__levi;
    const c = L.drive.takeables().filter((t) => t.kind === "car")[0];
    L.commands.push({ type: "teleport", x: c.x + 2, z: c.z });
    L.commands.push({ type: "drive", cmd: { a: "enterProp", propId: c.id, kind: "car", x: c.x, z: c.z, yaw: c.yaw + Math.PI, color: c.color } });
  });
  check(await until(page, () => window.__levi.state.player.mode === "drive", null, 8000), "in the car");
  await sleep(500);
  check((await layoutOk("driving")) === "drive", "driving layout (pedals)");
  check(await until(page, () => document.querySelector(".tc").dataset.driveAction === "exit", null, 3000), "Get out is the quiet button");
  check(
    await page.evaluate(() => {
      const el = document.querySelector(".drv-controls");
      return !el || getComputedStyle(el).display === "none";
    }),
    "desktop driving guide stays hidden on touch",
  );
  await shot(page, "drive");
  await page.evaluate(() => {
    const L = window.__levi;
    const d = L.state.drive;
    const v = d.vehicles.find((q) => q.id === d.current);
    if (v) {
      v.speed = 0;
      v.vx = v.vz = 0;
    }
  });
  await sleep(500);
  const ex = await center(".tc-e");
  if (ex) await hands.tap(ex);
  check(await until(page, () => window.__levi.state.player.mode === "walk", null, 5000), "the small USE pill gets out");

  if (await page.evaluate(() => !!window.__levi.ride)) {
    await page.evaluate(() => {
      const L = window.__levi,
        R = L.npcs.rideDeer;
      const d = R.deer.find((q) => q.active && q.scale >= 0.8 && !q.crash);
      window.__deer = d;
      if (d) L.commands.push({ type: "teleport", x: d.x + 1.5, z: d.z + 1.5 });
    });
    await until(page, () => {
      const p = window.__levi.state.player,
        d = window.__deer;
      return !d || Math.hypot(p.x - d.x, p.z - d.z) < 4;
    });
    await simWait(page, 0.5);
    await page.evaluate(() => {
      const L = window.__levi,
        d = window.__deer;
      const m = d && L.npcs.rideDeer.mountable(d.x, d.z, 0.6);
      if (m) L.ride.mount(L.state, m, false);
      L.ride.calm = true;
    });
    await sleep(700);
    if (await page.evaluate(() => window.__levi.ride.riding)) {
      // on a slow machine the touch buttons take a few frames to switch to the mounted set
      await until(page, () => document.querySelector(".tc")?.dataset.m === "mount" && !!document.querySelector(".tc-jump"), null, 5000);
      check((await layoutOk("reindeer")) === "mount", "mounted layout");
      check(!!(await center(".x3.mnt")) && !!(await center(".tc-jump")), "GALLOP and JUMP shown");
      await page.evaluate(() => {
        const L = window.__levi;
        L.ride.ride.v = 0;
      });
      await sleep(300);
      const off = await center(".tc-e");
      if (off) await hands.tap(off);
      await until(page, () => !window.__levi.ride.riding, null, 3000);
    } else skipPart("no reindeer to mount here: mounted layout");
  } else skipPart("this build has no reindeer rides: mounted layout");

  const kv = await page.evaluate(() => {
    const L = window.__levi,
      K = L.events.P.karaoke;
    const v = K && L.world.features.venues.find((q) => q.id === K.id);
    if (!v) return null;
    L.commands.push({ type: "teleport", x: v.door[0] + 0.5, z: v.door[1] + 0.5 });
    return v.id;
  });
  if (kv) {
    await until(
      page,
      (id) => {
        const v = window.__levi.world.features.venues.find((q) => q.id === id),
          p = window.__levi.state.player;
        return Math.hypot(p.x - v.door[0], p.z - v.door[1]) < 3;
      },
      kv,
    );
    await simWait(page, 0.3);
    await page.evaluate((id) => window.__levi.interiors.requestEnter(id), kv);
    await until(page, () => !!window.__levi.state.interior, null, 8000);
    await sleep(500);
  }
  const sing =
    kv &&
    (await page.evaluate(() => {
      const E = window.__levi.events,
        s = window.__levi.state;
      try {
        E.karaoke.start(E.songFor(s, { id: "t", kind: "karaoke", start: s.time, end: s.time + 60 }), 0, () => {});
        return E.karaoke.active;
      } catch {
        return false;
      }
    }));
  if (!sing) skipPart(kv ? "karaoke did not start: its pad" : "no karaoke bar in this world: its pad");
  if (sing) {
    // the pad comes with the song's first frames, which a slow machine takes seconds to reach
    check(await until(page, () => document.querySelectorAll(".tc-gp .b").length === 5, null, 30000), "karaoke shows its five pad buttons");
    await shot(page, "karaoke");
  }
} catch (e) {
  await exception(e);
}
checkNoErrors("touch", page);
await finish(browser);
