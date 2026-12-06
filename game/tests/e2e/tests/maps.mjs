// The reworked maps (src/maps), offline. Desktop: M opens the big map, a mouse drag pans it, the wheel and the
// − / = keys zoom it, the centre button and C bring you back, a click on a place opens its card and "Set waypoint"
// makes it the target; after M closes the map the minimap points at the target from its rim, in the right
// direction, with the distance; the minimap steps aside while the phone is open. Phone (iPhone 13 landscape):
// Menu → Map opens it, a one-finger drag pans, a pinch zooms, the + button zooms, the × closes it.
// SKIP unless `maprework` is on (VITE_FLAGS=maprework). Unit checks: node tests/maps-unit.mjs
import { chromium, devices } from "playwright";
import {
  GPU_ARGS,
  check,
  exception,
  finish,
  until,
  shot,
  watchErrors,
  checkNoErrors,
  boot,
  skipFlagOff,
  startNew,
  skipIntro,
  waitTitle,
  BASE,
} from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });

/** in-page: the big map's view */
const view = () => window.__levi.maps.big.debugState();

try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await boot(page);
  if (!(await page.evaluate(() => !!window.__levi.maps))) await skipFlagOff(browser, "maprework");
  // the village square at noon, offline, so the places around are the same every run
  await page.evaluate(() => {
    const L = window.__levi;
    L.commands.push({ type: "teleport", x: -1440, z: -1800 });
    L.state.time = Math.floor(L.state.time / 1440) * 1440 + 720;
  });
  await until(page, () => Math.hypot(window.__levi.state.player.x + 1440, window.__levi.state.player.z + 1800) < 30);
  check(await until(page, () => window.__levi.maps.mini.debugState().shown && window.__levi.maps.mini.debugState().draws > 2), "the minimap is up and drawing");

  // ---- open
  await page.keyboard.press("KeyM");
  check(await until(page, () => window.__levi.maps.big.debugState().open), "M opens the big map");
  const stage = await page.evaluate(() => document.querySelector(".map2-stage").getBoundingClientRect().toJSON());
  const me = await page.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
  let v = await page.evaluate(view);
  check(Math.hypot(v.cx - me.x, v.cz - me.z) < 1, "it opens centred on you");
  check(await until(page, () => window.__levi.maps.big.debugState().hits > 5), "places you can use have icons");
  check(await until(page, () => !window.__levi.maps.mini.debugState().shown), "the minimap is hidden under the big map");
  await shot(page, "open");

  // ---- pan with a mouse drag
  const mx = stage.x + stage.width / 2,
    my = stage.y + stage.height / 2;
  await page.mouse.move(mx, my);
  await page.mouse.down();
  await page.mouse.move(mx - 100, my - 50, { steps: 5 });
  await page.mouse.move(mx - 200, my - 100, { steps: 5 });
  await page.mouse.up();
  const v1 = await page.evaluate(view);
  check(
    Math.abs(v1.cx - v.cx - 200 * v.mpp) < 8 * v.mpp && Math.abs(v1.cz - v.cz - 100 * v.mpp) < 8 * v.mpp,
    `a drag pans the map with the mouse (${(v1.cx - v.cx).toFixed(0)}, ${(v1.cz - v.cz).toFixed(0)} m)`,
  );
  check((await page.evaluate(view)).picked === null, "a drag does not pick a place");

  // ---- zoom: wheel at a point keeps that point, then the keys
  const wx = v1.cx + (300 - v1.w / 2) * v1.mpp;
  await page.mouse.move(stage.x + 300, my);
  await page.mouse.wheel(0, -240);
  const v2 = await until(page, (m) => window.__levi.maps.big.debugState().mpp < m * 0.8 && window.__levi.maps.big.debugState(), v1.mpp);
  check(!!v2, `the wheel zooms in (${v1.mpp.toFixed(2)} → ${v2 ? v2.mpp.toFixed(2) : "?"} m a pixel)`);
  if (v2) check(Math.abs(v2.cx + (300 - v2.w / 2) * v2.mpp - wx) < 3, "the point under the cursor stays put");
  const z0 = (await page.evaluate(view)).mpp;
  await page.keyboard.press("Minus");
  const z1 = (await page.evaluate(view)).mpp;
  await page.keyboard.press("Equal");
  const z2 = (await page.evaluate(view)).mpp;
  check(z1 > z0 * 1.4 && Math.abs(z2 - z0) < 0.01, `− zooms out and = back in (${z0.toFixed(2)} → ${z1.toFixed(2)} → ${z2.toFixed(2)})`);
  await page.click(".map2-ctl [data-a=out]");
  check((await page.evaluate(view)).mpp > z2 * 1.4, "the − button zooms out");

  // ---- centre on me: the button and C
  await page.click(".map2-ctl [data-a=me]");
  v = await page.evaluate(view);
  check(Math.hypot(v.cx - me.x, v.cz - me.z) < 1, "the centre button brings the map back to you");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  const moved = await page.evaluate(view);
  check(moved.cx > v.cx + 100 * v.mpp, "arrow keys pan");
  await page.keyboard.press("KeyC");
  v = await page.evaluate(view);
  check(Math.hypot(v.cx - me.x, v.cz - me.z) < 1, "C centres on you too");

  // ---- pick the farthest place on screen and make it the waypoint
  await page.waitForTimeout(150);
  const far = await page.evaluate((me) => {
    const ps = window.__levi.maps.big.placesOnScreen().filter((p) => p.x > 40 && p.y > 40 && p.x < window.innerWidth - 420 && p.y < 560);
    ps.sort((a, b) => Math.hypot(b.wx - me.x, b.wz - me.z) - Math.hypot(a.wx - me.x, a.wz - me.z));
    return ps[0] ?? null;
  }, me);
  check(!!far && Math.hypot(far.wx - me.x, far.wz - me.z) > 200, `a place over 200 m away is on the map (${far?.name})`);
  if (far) {
    await page.mouse.click(stage.x + far.x, stage.y + far.y);
    check(await until(page, (n) => window.__levi.maps.big.debugState().picked === n, far.name), "a click on it opens its card");
    const card = await page.evaluate(() => document.querySelector(".map2-card.show b")?.textContent ?? "");
    check(card === far.name, `the card names it ("${card}")`);
    await shot(page, "card");
    await page.click(".map2-card [data-a=waypoint]");
    const wp = await page.evaluate(() => ({ t: window.__levi.events.guideTarget, btn: document.querySelector(".map2-card [data-a=waypoint]").textContent }));
    check(!!wp.t && Math.hypot(wp.t.x - far.wx, wp.t.z - far.wz) < 1 && wp.t.label === far.name, "Set waypoint makes it the target (the Show on map slot)");
    check(wp.btn === "Clear waypoint", "and the button offers to clear it");

    // ---- close; the minimap points at it from the rim
    await page.keyboard.press("KeyM");
    check(await until(page, () => !window.__levi.maps.big.debugState().open), "M closes the big map");
    check(await until(page, () => window.__levi.maps.mini.debugState().shown), "the minimap comes back");
    const arrow = await until(page, () => {
      const a = window.__levi.maps.mini.debugState().arrow;
      return a.target && !a.inside && a.text ? a : null;
    });
    check(!!arrow, "the minimap shows an arrow on its rim for the target off the map");
    if (arrow) {
      const p = await page.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
      const want = Math.atan2(far.wx - p.x, -(far.wz - p.z));
      const diff = Math.abs(((arrow.angle - want + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      check(diff < 0.1, `it points at the target (${arrow.angle.toFixed(2)} rad, the target is at ${want.toFixed(2)})`);
      const d = Math.hypot(far.wx - p.x, far.wz - p.z);
      const text = d < 995 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : `${(d / 1000).toFixed(1)} km`;
      check(arrow.text === text, `with the distance ("${arrow.text}", ${d.toFixed(0)} m)`);
    }
    await shot(page, "minimap");
  }

  // ---- the phone: the minimap steps aside
  await page.keyboard.press("KeyO");
  check(await until(page, () => window.__levi.phone.isOpen), "O opens the phone");
  check(await until(page, () => !window.__levi.maps.mini.debugState().shown), "the minimap steps aside while the phone is open");
  await page.keyboard.press("KeyO");
  check(await until(page, () => !window.__levi.phone.isOpen && window.__levi.maps.mini.debugState().shown), "and is back after");
  checkNoErrors("desktop", page);

  // ---- a phone: menu → map, drag, pinch, the + button, ×
  const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
  const ph = watchErrors(await ctx.newPage());
  await ph.goto(`${BASE}/?debug&season=off&wx=calm&lowgfx=1`);
  await waitTitle(ph);
  await startNew(ph);
  check(await skipIntro(ph, { synthetic: true }), "phone: in the game");
  const cdp = await ctx.newCDPSession(ph);
  const touch = (type, pts) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i, radiusX: 8, radiusY: 8, force: 1 })) });
  const centreOf = (sel) =>
    ph.evaluate((s) => {
      const e = [...document.querySelectorAll(s)].find((q) => q.getBoundingClientRect().width > 0);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel);
  const tap = async (p) => {
    await touch("touchStart", [p]);
    await touch("touchEnd", []);
  };
  await tap(await centreOf(".tc-menu"));
  const mapBtn = await ph.evaluate(() => {
    const b = [...document.querySelectorAll(".tc-top .b")].find((e) => e.textContent.trim() === "Map" && e.getBoundingClientRect().width > 0);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  check(!!mapBtn, "phone: Menu shows the Map button");
  if (mapBtn) await tap(mapBtn);
  check(await until(ph, () => window.__levi.maps.big.debugState().open), "phone: Map opens the big map");
  const st = await ph.evaluate(() => document.querySelector(".map2-stage").getBoundingClientRect().toJSON());
  const c0 = { x: st.x + st.width / 2, y: st.y + st.height / 2 };
  let pv = await ph.evaluate(view);
  check(pv.w > 700, `phone: the map has the screen (${pv.w} × ${pv.h} px)`);
  await touch("touchStart", [c0]);
  for (let i = 1; i <= 6; i++) await touch("touchMove", [{ x: c0.x - i * 20, y: c0.y }]);
  await touch("touchEnd", []);
  const pv1 = await ph.evaluate(view);
  check(Math.abs(pv1.cx - pv.cx - 120 * pv.mpp) < 10 * pv.mpp && pv1.picked === null, `phone: a one-finger drag pans (${(pv1.cx - pv.cx).toFixed(0)} m)`);
  pv = pv1;
  await touch("touchStart", [
    { x: c0.x - 40, y: c0.y },
    { x: c0.x + 40, y: c0.y },
  ]);
  for (let i = 1; i <= 6; i++)
    await touch("touchMove", [
      { x: c0.x - 40 - i * 15, y: c0.y },
      { x: c0.x + 40 + i * 15, y: c0.y },
    ]);
  await touch("touchEnd", []);
  const pv2 = await ph.evaluate(view);
  check(pv2.mpp < pv.mpp * 0.5, `phone: pinching out zooms in (${pv.mpp.toFixed(2)} → ${pv2.mpp.toFixed(2)})`);
  await tap(await centreOf(".map2-ctl [data-a=out]"));
  check((await ph.evaluate(view)).mpp > pv2.mpp * 1.4, "phone: the − button zooms out");
  await tap(await centreOf(".map2-ctl [data-a=me]"));
  const pv3 = await ph.evaluate(view);
  const pme = await ph.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
  check(Math.hypot(pv3.cx - pme.x, pv3.cz - pme.z) < 1, "phone: the centre button brings it back to you");
  await shot(ph, "phone");
  await tap(await centreOf(".tc-x"));
  check(await until(ph, () => !window.__levi.maps.big.debugState().open), "phone: × closes the map");
  checkNoErrors("phone", ph);
} catch (e) {
  await exception(e);
}
await finish(browser);
