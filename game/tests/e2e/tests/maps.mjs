// The reworked maps (src/maps), offline. Desktop: M opens the big map, a mouse drag pans it, the wheel and the
// − / = keys zoom it, the centre button and C bring you back, a click on a place opens its card and "Set waypoint"
// makes it the target; after M closes the map the minimap points at the target from its rim, in the right
// direction, with the distance; the minimap steps aside while the phone is open. Teleport hotspots: a hotspot's
// card offers Teleport, which moves you there through the sim; straight after, the card says it is recharging; on a
// lift it says why not; an ordinary place offers no hotspot teleport. Night: at 22:00 both maps switch to the dark
// palette, never while the big map is open, and back by day. Phone (iPhone 13 landscape): a small minimap under the
// clock, clear of the touch buttons and the money plate, that a tap turns into the big map and that steps aside for
// the phone and a wheel; Menu → Map opens the big map, a one-finger drag pans, a pinch zooms, the + button zooms,
// the × closes it.
// Unit checks: node tests/maps-unit.mjs
import { chromium, devices } from "playwright";
import { GPU_ARGS, check, exception, finish, until, shot, watchErrors, checkNoErrors, boot, startNew, skipIntro, waitTitle, BASE, OUT } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });

/** in-page: the big map's view */
const view = () => window.__levi.maps.big.debugState();
/** Move the game clock forward to this hour (online the clock is the shared one: move its debug offset). */
const setHour = (page, h) =>
  page.evaluate((h) => {
    const s = window.__levi.state;
    const c = window.__leviClock;
    const d = (((h * 60 - (s.time % 1440)) % 1440) + 1440) % 1440;
    if (c && s.clockShared) c.debugOffsetMs += d * 1000;
    else s.time += d;
  }, h);

try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await boot(page);
  // the village square at noon, so the places around and the palette are the same every run
  await page.evaluate(() => window.__levi.commands.push({ type: "teleport", x: -1440, z: -1800 }));
  await setHour(page, 12);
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
  const tilePass = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const big = window.__levi.maps.big;
        const seen = [];
        let frames = 0;
        const pan = () => {
          big.pan(12, 3);
          const state = big.debugState();
          seen.push([state.tileBand, state.wantedBand, state.tilesComplete]);
          if (++frames < 45) return requestAnimationFrame(pan);
          resolve(seen);
        };
        requestAnimationFrame(pan);
      }),
  );
  check(
    tilePass.every(([shown, wanted, complete]) => shown >= wanted && shown <= 5 && complete),
    `the map publishes every tile of one complete band while settling (${tilePass.map((p) => p.join("/")).join(", ")})`,
  );
  await page.setViewportSize({ width: 1600, height: 1100 });
  const large = await until(page, () => {
    const state = window.__levi.maps.big.debugState();
    return state.w > 1200 && state.settled && state;
  });
  check(
    !!large && large.tilesComplete && large.tileBand === large.wantedBand && large.tiles <= 40,
    `low graphics keeps a complete large viewport inside its tile cache (${large?.tiles ?? "no"} tiles)`,
  );
  await page.setViewportSize({ width: 1280, height: 720 });
  await until(page, () => window.__levi.maps.big.debugState().w < 1100 && window.__levi.maps.big.debugState().settled);
  const preview = await page.evaluate(() => {
    const big = window.__levi.maps.big;
    const p = big.placesOnScreen()[0];
    big.pan(40, 20);
    const canvas = document.querySelector(".map2-stage canvas");
    const m = new DOMMatrix(canvas.style.transform);
    const v = big.debugState();
    const x = v.w / 2 + m.a * (p.x - v.w / 2) + m.e;
    const y = v.h / 2 + m.d * (p.y - v.h / 2) + m.f;
    const tapped = big.tapAt(x, y);
    big.tapAt(-1000, -1000);
    return { transform: canvas.style.transform, expected: p.name, tapped };
  });
  check(preview.transform.includes("translate") && preview.transform.includes("scale"), `pan moves the canvas as a compositor preview (${preview.transform})`);
  check(preview.tapped === preview.expected, `a transformed place stays tappable (${preview.expected})`);
  await page.evaluate(() => window.__levi.maps.big.centre());
  await until(page, () => window.__levi.maps.big.debugState().settled);
  const raster = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const big = window.__levi.maps.big;
        const before = big.debugState().baseDraws;
        let frames = 0;
        const pan = () => {
          big.pan(1, 0);
          if (++frames < 60) return requestAnimationFrame(pan);
          resolve({ draws: big.debugState().baseDraws - before, frames });
        };
        requestAnimationFrame(pan);
      }),
  );
  check(raster.draws <= raster.frames * 0.6, `pan limits full map redraws to about 30 Hz (${raster.draws} redraws in ${raster.frames} frames)`);
  await page.evaluate(() => window.__levi.maps.big.centre());
  await until(page, () => window.__levi.maps.big.debugState().settled);
  v = await page.evaluate(view);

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
  await until(page, () => window.__levi.maps.big.debugState().settled && window.__levi.maps.big.debugState().hits > 0);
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

  // ---- teleport hotspots
  const hs = await page.evaluate(() => window.__levi.maps.hotspots.map((h) => ({ id: h.id, name: h.name, x: h.x, z: h.z })));
  check(hs.length >= 6 && hs.length <= 10, `a short list of hotspots (${hs.map((h) => h.id).join(", ")})`);
  const lands = await page.evaluate(() => window.__levi.maps.landings());
  const stuck = lands.filter((l) => !l.free || l.car < 3.2);
  check(
    stuck.length === 0,
    `every hotspot lands on free ground, clear of buildings, poles, huts, decorations and cars (${stuck.map((l) => l.id).join(", ") || "all clear"})`,
  );
  const front = hs.find((h) => h.id === "front");
  const square = hs.find((h) => h.id === "square");
  const pickOn = async (name) => {
    const p = await until(page, (n) => window.__levi.maps.big.debugState().settled && window.__levi.maps.big.placeOnScreen(n), name);
    if (!p) return false;
    await page.mouse.click(stage.x + p.x, stage.y + p.y);
    return !!(await until(page, (n) => window.__levi.maps.big.debugState().picked === n, name));
  };
  // the open map pauses the sim: in the air when it opens, the card says "land first" until it closes
  const standing = await until(page, () => {
    const p = window.__levi.state.player;
    return p.grounded && !p.trick && !p.liftDrop;
  });
  check(
    !!standing,
    `standing on the ground before the map opens (${await page.evaluate(() => {
      const p = window.__levi.state.player;
      return `${p.mode}, grounded ${p.grounded}, trick ${!!p.trick}, lift drop ${!!p.liftDrop}, y ${p.y.toFixed(2)} over ${window.__levi.world.heightAt(p.x, p.z).toFixed(2)}, vy ${p.vy.toFixed(2)}`;
    })})`,
  );
  await page.keyboard.press("KeyM");
  check(await until(page, () => window.__levi.maps.big.debugState().open), "M opens the big map again");
  await page.keyboard.press("KeyC");
  check(!!front && (await pickOn(front.name)), "the Front Slope hotspot is on the map, and a click opens its card");
  let bs = await page.evaluate(view);
  check(bs.hop === "front" && bs.teleport === "on", `its card offers Teleport (${bs.teleport}: "${bs.hopText}")`);
  await shot(page, "hotspot");
  await page.click(".map2-card [data-a=teleport]");
  check(await until(page, () => !window.__levi.maps.big.debugState().open), "Teleport closes the map");
  check(
    await until(page, (f) => Math.hypot(window.__levi.state.player.x - f.x, window.__levi.state.player.z - f.z) < 2, front),
    "and puts you at the hotspot (through the sim's command queue)",
  );
  const stand = await page.evaluate(() => {
    const p = window.__levi.state.player;
    return { dy: p.y - window.__levi.world.heightAt(p.x, p.z), grounded: p.grounded };
  });
  check(Math.abs(stand.dy) < 0.3 && stand.grounded, `on the ground (${stand.dy.toFixed(2)} m from it)`);
  check((await page.evaluate(() => window.__levi.state.cooldown.hop)) !== undefined, "the recharge starts");
  await page.keyboard.press("KeyM");
  await until(page, () => window.__levi.maps.big.debugState().open);
  check(!!square && (await pickOn(square.name)), "the village square hotspot is on the map");
  bs = await page.evaluate(view);
  check(bs.teleport === "off" && /^Teleport: recharging, ready in [12]:\d\d$/.test(bs.hopText), `straight after, it is recharging ("${bs.hopText}")`);
  await shot(page, "recharging");
  // on a lift: refused for the hotel start's reason (the sim is paused under the map, so the state holds)
  await page.evaluate(() => {
    window.__levi.state.cooldown.hop = undefined;
    window.__levi.state.player.mode = "lift";
  });
  const lift = await until(page, () => /lift/.test(window.__levi.maps.big.debugState().hopText) && window.__levi.maps.big.debugState());
  check(!!lift && lift.teleport === "off", `on a lift the card says why not ("${lift ? lift.hopText : "?"}")`);
  await shot(page, "refused");
  await page.evaluate(() => (window.__levi.state.player.mode = "walk"));
  check(await until(page, () => window.__levi.maps.big.debugState().teleport === "on"), "off the lift it may go again");
  const plain = await page.evaluate((hs) => {
    const far = (p) => hs.every((h) => Math.hypot(h.x - p.wx, h.z - p.wz) > 60);
    return window.__levi.maps.big.placesOnScreen().find((p) => far(p) && p.x > 40 && p.y > 40 && p.x < window.innerWidth - 420 && p.y < 560) ?? null;
  }, hs);
  if (plain) {
    await page.mouse.click(stage.x + plain.x, stage.y + plain.y);
    await until(page, (n) => window.__levi.maps.big.debugState().picked === n, plain.name);
    bs = await page.evaluate(view);
    check(bs.hop === null && bs.hopText === "", `an ordinary place (${plain.name}) is no hotspot: a waypoint, and only the debug build's teleport`);
  }

  // ---- night: both maps go dark, never while the big map is open
  check(!(await page.evaluate(view)).night, "by day the big map is pale");
  await setHour(page, 22);
  // the hour has moved and a few frames have run with the map open
  await until(page, () => Math.floor((window.__levi.state.time % 1440) / 60) === 22);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
  check(!(await page.evaluate(view)).night, "the palette does not switch under the open big map");
  await page.keyboard.press("KeyM");
  check(await until(page, () => window.__levi.maps.mini.debugState().night), "at 22:00, with the map closed, the minimap switches to night");
  check(await until(page, () => !window.__levi.maps.mini.debugState().fading), "the old picture fades out");
  const mm = await page.evaluate(() => window.__levi.maps.mini.debugState().box);
  await page.screenshot({ path: `${OUT}/shots/maps_night-minimap.png`, clip: { x: mm.x - 6, y: mm.y - 6, width: mm.w + 12, height: mm.h + 12 } });
  await page.keyboard.press("KeyM");
  check(
    await until(
      page,
      () => window.__levi.maps.big.debugState().open && window.__levi.maps.big.debugState().night && window.__levi.maps.big.debugState().settled,
    ),
    "and the big map opens dark",
  );
  await shot(page, "night");
  await page.keyboard.press("KeyM");
  await setHour(page, 12);
  check(await until(page, () => !window.__levi.maps.mini.debugState().night), "by day they are pale again");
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
  /** the centre of the first visible match, once there is one */
  const centreWhen = (sel) =>
    until(
      ph,
      (s) => {
        const e = [...document.querySelectorAll(s)].find((q) => q.getBoundingClientRect().width > 0);
        if (!e) return null;
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      sel,
    );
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
  const px = await ph.evaluate(() => {
    const canvas = document.querySelector(".map2-stage canvas");
    return canvas.width / canvas.getBoundingClientRect().width;
  });
  check(px <= 1.51, `phone: the big map backing ratio is capped (${px.toFixed(2)}x)`);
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

  // ---- the phone's own small minimap
  const pm = await until(ph, () => {
    const d = window.__levi.maps.mini.debugState();
    return d.visible && d.box.w > 0 ? d : null;
  });
  check(!!pm, "phone: a minimap is on screen");
  if (pm) {
    check(pm.box.w <= 96 && pm.box.h <= 96, `phone: it is small (${Math.round(pm.box.w)} × ${Math.round(pm.box.h)} px)`);
    const clashes = () =>
      ph.evaluate(() => {
        const d = window.__levi.maps.mini.debugState();
        const b = d.box;
        const out = [];
        const over = (r) => r.width > 0 && r.left < b.x + b.w && r.right > b.x && r.top < b.y + b.h && r.bottom > b.y;
        for (const e of document.querySelectorAll(".tc .b, .hud-tl, .hud-tr, .tc-ph, .toasts")) {
          const r = e.getBoundingClientRect();
          if (getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden" && over(r))
            out.push(`${e.className} at ${Math.round(r.left)}–${Math.round(r.right)} px, the minimap from ${Math.round(b.x)} px`);
        }
        return out;
      });
    // it places itself on the next frame after showing, and again a frame after a mode button comes or goes (RADIO
    // in a car): give it a moment to settle, then report what is in the way, if anything
    await until(ph, () => window.__levi.maps.mini.debugState().box.x > 20);
    for (let i = 0; i < 20 && (await clashes()).length; i++) await ph.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
    const clash = await clashes();
    check(clash.length === 0, `phone: it is clear of the touch buttons and the money plate (${clash.join(", ") || "nothing in the way"})`);
    const safe = await ph.evaluate(() => {
      const r = document.querySelector(".ui").getBoundingClientRect();
      return { l: r.left, t: r.top };
    });
    check(pm.box.x >= safe.l && pm.box.y >= safe.t, "phone: and inside the safe area, clear of the notch");
    await shot(ph, "phone-minimap");
    await tap({ x: pm.box.x + pm.box.w / 2, y: pm.box.y + pm.box.h / 2 });
    check(await until(ph, () => window.__levi.maps.big.debugState().open), "phone: a tap on the minimap opens the big map");
    check(await until(ph, () => !window.__levi.maps.mini.debugState().visible), "phone: the minimap is not shown under it");
    await tap(await centreWhen(".tc-x"));
    await until(ph, () => !window.__levi.maps.big.debugState().open);
    check(await until(ph, () => window.__levi.maps.mini.debugState().visible), "phone: it is back after the map");
    await tap(await centreWhen(".tc-ph"));
    check(await until(ph, () => window.__levi.phone.isOpen), "phone: the phone opens");
    check(await until(ph, () => !window.__levi.maps.mini.debugState().visible), "phone: the minimap steps aside for the phone");
    await tap(await centreWhen(".tc-x"));
    await until(ph, () => !window.__levi.phone.isOpen);
    check(await until(ph, () => window.__levi.maps.mini.debugState().visible), "phone: and comes back");
    await tap(await centreWhen(".tc-h"));
    const wheelOpen = await until(ph, () => window.__levi.wheels.info.open !== null);
    check(!!wheelOpen, `phone: the Hands button opens a wheel (${wheelOpen})`);
    if (wheelOpen) {
      check(await until(ph, () => !window.__levi.maps.mini.debugState().visible), "phone: the minimap steps aside for a wheel");
      await shot(ph, "phone-wheel");
      await ph.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", key: "Escape", bubbles: true })));
      check(
        await until(ph, () => window.__levi.wheels.info.open === null && window.__levi.maps.mini.debugState().visible),
        "phone: and comes back when it closes",
      );
    }
  }
  checkNoErrors("phone", ph);
} catch (e) {
  await exception(e);
}
await finish(browser);
