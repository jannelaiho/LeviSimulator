// Touch smoke test: Chromium with an iPhone 13 landscape profile: touch UI comes up (html.touch.phone, on-screen buttons),
// the intro skips, the player stands in the village.
// (touch3) then the per-mode layouts with real (CDP) touches: the on-foot thumb arc, driving with the GAS / BRAKE pedals
// while the stick steers, the reindeer layout (GALLOP), a minigame pad (karaoke lanes + Flee needs a hold).
import { chromium, devices } from "playwright";
import { BASE, GPU_ARGS, check, exception, finish, shot, startNew, waitTitle, skipIntro, watchErrors, checkNoErrors, until, sleep, simWait } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
const page = watchErrors(await ctx.newPage());
await page.goto(`${BASE}/?debug&season=off&wx=calm`);
await waitTitle(page);
await startNew(page);
// skip the intro with the key event (no keyboard on a phone) until the HUD is live
check(await skipIntro(page, { synthetic: true }), "character made, intro skipped, HUD up");
await page.waitForTimeout(1500); // first frames of the game for the screenshot
await shot(page, "game");
const st = await page.evaluate(() => ({
  touch: document.documentElement.className,
  btns: document.querySelectorAll("[class*=touch] button, .tc-btn, .tc.on .b").length,
  mode: window.__levi.state.player.mode,
}));
console.log(st);
check(/\btouch\b/.test(st.touch) && /\bphone\b/.test(st.touch), `touch + phone layout (html class "${st.touch}")`);
check(st.btns > 0, `${st.btns} on-screen buttons`);
check(st.mode === "walk", "player on foot");

// ---- (touch3) layouts per mode, driven with real touch events
const cdp = await ctx.newCDPSession(page);
const touch = (type, pts) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id ?? 0, radiusX: 8, radiusY: 8, force: 1 })) });
const center = (sel) =>
  page.evaluate((s) => {
    const e = [...document.querySelectorAll(s)].find((q) => q.getBoundingClientRect().width > 0 && getComputedStyle(q).display !== "none");
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
/** visible touch buttons: none under 44 px, none overlapping, none in the middle of the view */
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
      if (!hid && q.width > 0) out.push({ c: e.className, x: q.left, y: q.top, w: q.width, h: q.height });
    }
    return { out, m: document.querySelector(".tc")?.dataset.m, W: innerWidth, H: innerHeight };
  });
  const small = r.out.filter((o) => o.w < 44 || o.h < 44).map((o) => o.c);
  let ov = 0;
  for (let i = 0; i < r.out.length; i++)
    for (let j = i + 1; j < r.out.length; j++) {
      const a = r.out[i],
        b = r.out[j];
      if (a.x < b.x + b.w - 2 && b.x < a.x + a.w - 2 && a.y < b.y + b.h - 2 && b.y < a.y + a.h - 2) ov++;
    }
  const mid = r.out.filter((o) => o.x < r.W * 0.7 && o.x + o.w > r.W * 0.3 && o.y < r.H * 0.7 && o.y + o.h > r.H * 0.2).map((o) => o.c);
  check(
    !small.length && !ov && !mid.length,
    `${name} [${r.m}]: ${r.out.length} buttons, >= 44 px (${small.join(",") || "ok"}), ${ov} overlaps, centre clear (${mid.join(",") || "ok"})`,
  );
  return r.m;
};
try {
  check((await layoutOk("on foot")) === "foot", "on-foot layout");
  check(!!(await center(".tc-e, .tc-h")), "USE / HANDS in the thumb arc");

  // JUMP charges while the finger is down and jumps when it lifts; a finger slid off the button lets go without a jump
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
    await touch("touchStart", [{ ...jb, id: 4 }]);
    await simWait(page, 1.2);
    const held = await count();
    const charging = await page.evaluate(() => !!window.__levi.state.player.jumpCharge);
    await touch("touchEnd", []);
    await until(page, () => !window.__levi.state.player.grounded, null, 3000);
    await until(page, () => window.__levi.state.player.grounded, null, 5000);
    check(held === 0 && charging && (await count()) === 1, `JUMP held 1.2 s: no jump while held (${held}), charging, one jump on lifting the finger`);
    await sleep(500);
    await takeoffs();
    await touch("touchStart", [{ ...jb, id: 5 }]);
    await sleep(600);
    await touch("touchMove", [{ x: jb.x - 160, y: jb.y - 120, id: 5 }]);
    await sleep(100);
    await touch("touchEnd", []);
    await sleep(1000);
    check((await count()) === 0, "a finger slid off JUMP lets go without jumping");
    // a touch the system cancels (an edge swipe, a notification) is not a jump either
    await takeoffs();
    await touch("touchStart", [{ ...jb, id: 6 }]);
    await sleep(600);
    const charged = await page.evaluate(() => !!window.__levi.state.player.jumpCharge);
    await touch("touchCancel", []);
    await sleep(1000);
    check(charged && (await count()) === 0, `a cancelled touch on JUMP drops the charge without jumping (charging ${charged})`);
    await page.evaluate(() => (window.__tj.stop = true));
  }

  // driving: GAS pedal (no stick needed), the stick only steers, BRAKE slows then reverses
  await page.evaluate(() => {
    const L = window.__levi;
    const c = L.drive.takeables().filter((t) => t.kind === "car")[0];
    L.commands.push({ type: "teleport", x: c.x + 2, z: c.z });
    L.commands.push({ type: "drive", cmd: { a: "enterProp", propId: c.id, kind: "car", x: c.x, z: c.z, yaw: c.yaw + Math.PI, color: c.color } });
  });
  check(await until(page, () => window.__levi.state.player.mode === "drive", null, 8000), "in the car");
  await sleep(500);
  check((await layoutOk("driving")) === "drive", "driving layout (pedals)");
  check(
    await page.evaluate(() => {
      const el = document.querySelector(".drv-controls");
      return !el || getComputedStyle(el).display === "none";
    }),
    "desktop driving guide stays hidden on touch",
  );
  await shot(page, "drive");
  const vs = () =>
    page.evaluate(() => {
      const d = window.__levi.state.drive;
      const v = d.vehicles.find((q) => q.id === d.current);
      return v ? v.speed : 0;
    });
  const gas = await center(".x3.gas"),
    brk = await center(".x3.brk");
  // the pedals are held in sim seconds at the debug time scale 4 (__levi.timeScale: the car takes the same steps)
  await page.evaluate(() => window.__levi.timeScale(4));
  await touch("touchStart", [{ ...gas, id: 1 }]);
  await simWait(page, 2.5);
  const v1 = await vs();
  await touch("touchEnd", []);
  await touch("touchStart", [{ ...brk, id: 2 }]);
  await simWait(page, 4.5);
  const v2 = await vs();
  await touch("touchEnd", []);
  check(v1 > 1.5 && v2 < 0, `GAS drives (${v1.toFixed(1)} m/s), holding BRAKE stops then reverses (${v2.toFixed(1)} m/s)`);
  await simWait(page, 1.5);
  await page.evaluate(() => window.__levi.timeScale(1));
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
  if (ex) {
    await touch("touchStart", [{ ...ex, id: 3 }]);
    await sleep(80);
    await touch("touchEnd", []);
  }
  check(await until(page, () => window.__levi.state.player.mode === "walk", null, 5000), "the small USE pill gets out");

  // a reindeer: GALLOP and JUMP buttons, HANDS = pat, no HIT
  if (await page.evaluate(() => !!window.__levi.ride)) {
    await page.evaluate(() => {
      const L = window.__levi,
        R = L.npcs.rideDeer;
      const d = R.deer.find((q) => q.active && q.scale >= 0.8 && !q.crash);
      window.__deer = d;
      if (d) L.commands.push({ type: "teleport", x: d.x + 1.5, z: d.z + 1.5 });
    });
    // arrived beside it, then a moment for the world around to stream in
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
      check((await layoutOk("reindeer")) === "mount", "mounted layout");
      check(!!(await center(".x3.mnt")) && !!(await center(".tc-jump")), "GALLOP and JUMP shown"); // (deerhit) the reindeer jumps
      await page.evaluate(() => {
        const L = window.__levi;
        L.ride.ride.v = 0;
      });
      await sleep(300);
      const off = await center(".tc-e");
      if (off) {
        await touch("touchStart", [{ ...off, id: 4 }]);
        await sleep(80);
        await touch("touchEnd", []);
      }
      await until(page, () => !window.__levi.ride.riding, null, 3000);
    } else console.log("no reindeer to mount here");
  }

  // a minigame pad: karaoke lanes for both thumbs, Flee wants a hold (a tap is ignored). Karaoke runs in the karaoke bar.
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
  if (!kv) console.log("no karaoke bar in this world");
  if (sing) {
    await sleep(800);
    const lanes = await page.evaluate(() => [...document.querySelectorAll(".tc-gp .b")].map((b) => b.textContent));
    check((await layoutOk("karaoke")) === "game" && lanes.length === 5, `karaoke pad: ${lanes.join(" ")}`);
    await shot(page, "karaoke");
    const q = await center(".tc-gp .quit");
    if (!q) throw new Error("no Flee button");
    await touch("touchStart", [{ ...q, id: 5 }]);
    await sleep(80);
    await touch("touchEnd", []);
    await sleep(300);
    const still = await page.evaluate(() => window.__levi.events.karaoke.active);
    await touch("touchStart", [{ ...q, id: 6 }]);
    await sleep(800);
    await touch("touchEnd", []);
    check(still && (await until(page, () => !window.__levi.events.karaoke.active, null, 3000)), "Flee: a tap is ignored, a hold leaves the stage");
  }
} catch (e) {
  await exception(e);
}
checkNoErrors("touch", page);
await finish(browser);
