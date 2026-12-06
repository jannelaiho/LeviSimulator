// (tuikku) Tuikkuu, the panorama restaurant, two players online: A on a desktop walks up to the door and goes in
// with E, the window view is painted and on the glass, the food line opens its choice wheel, a munkki is
// bought by key and the wheel stays open, A sits on a chair at a table and stands up again; B on a phone sees A
// inside from out on the snow, goes in with the on-screen USE button, sees A in the room, buys a drink at the bar by
// tapping the wheel and leaves through the door by touch; A leaves with E and B sees A back outside.
// SKIP unless `tuikku` is on (`VITE_FLAGS=tuikku`). Unit checks: `node tests/tuikku-unit.mjs`.
import { chromium, devices } from "playwright";
import {
  BASE,
  GPU_ARGS,
  SLACK,
  check,
  exception,
  finish,
  until,
  shot,
  watchErrors,
  checkNoErrors,
  boot,
  waitTitle,
  startNew,
  skipIntro,
  skipFlagOff,
  worldTo,
  sleep,
} from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const ID = "v22";
/** the choice wheel's state */
const wheel = (P) => P.evaluate(() => window.__levi.choice.info);
/** stand at (x, z) in the interior, facing yaw */
const standIn = (P, x, z, yaw) =>
  P.evaluate(
    ([x, z, yaw]) => {
      const L = window.__levi,
        it = L.state.interior;
      it.x = x;
      it.z = z;
      it.yaw = yaw;
      L.rig.yaw = yaw;
    },
    [x, z, yaw],
  );
/** outside, 1.6 m in front of the door, facing it; the prompt is the debug line on a desktop, the shown line on touch */
const toDoor = async (P) => {
  const d = await P.evaluate((id) => {
    const v = window.__levi.world.features.venues.find((q) => q.id === id);
    const dx = v.door[0] - v.x,
      dz = v.door[1] - v.z,
      l = Math.hypot(dx, dz);
    const x = v.door[0] + (dx / l) * 1.6,
      z = v.door[1] + (dz / l) * 1.6,
      yaw = Math.atan2(dx, dz);
    window.__levi.commands.push({ type: "teleport", x, z, yaw });
    window.__levi.rig.yaw = yaw;
    return { x, z };
  }, ID);
  const near = await until(P, (d) => Math.hypot(window.__levi.state.player.x - d.x, window.__levi.state.player.z - d.z) < 0.6, d, 8000);
  const ok = await promptIs(P, "Tuikkuu", 8000);
  const now = await P.evaluate((d) => {
    const p = window.__levi.state.player;
    return `${p.mode} ${Math.hypot(p.x - d.x, p.z - d.z).toFixed(1)} m off, prompt "${(window.__leviPromptAll?.() || document.querySelector(".hud-prompt")?.textContent) ?? ""}"`;
  }, d);
  return { ok: !!near && !!ok, now };
};
/** the prompt line: the debug line before fading on a desktop, the shown line on touch */
const promptLine = (P) => P.evaluate(() => (window.__leviPromptAll?.() || document.querySelector(".hud-prompt")?.textContent) ?? "");
/** wait until the prompt line matches `re` (a source string), so one press acts on the right target */
const promptIs = (P, re, ms = 4000) =>
  until(P, (re) => new RegExp(re).test((window.__leviPromptAll?.() || document.querySelector(".hud-prompt")?.textContent) ?? ""), re, ms);
const inside = (P) =>
  until(P, (id) => window.__levi.state.interior?.id === id && window.__levi.state.player.mode === "inside" && !window.__levi.interiors.busy, ID, 15000);
const outside = (P) =>
  until(P, () => !window.__levi.state.interior && window.__levi.state.player.mode !== "inside" && !window.__levi.interiors.busy, null, 15000);
/** once the prompt names the counter (`label`), one press opens its wheel showing `id` */
const openCounter = async (P, press, label, id) => {
  if (!(await promptIs(P, label))) return null;
  await press();
  return until(P, (id) => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes(id) && window.__levi.choice.info, id, 3000);
};
const moneyAfter = (P, m0, ms = 3000) => until(P, (m0) => window.__levi.state.stats.money < m0 && window.__levi.state.stats.money, m0, ms);

try {
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const A = watchErrors(await ctxA.newPage());
  await boot(A, { online: true });
  if (!(await A.evaluate(() => !!window.__levi.scene.getObjectByName("tuikku")))) await skipFlagOff(browser, "tuikku");
  check(!!(await worldTo(A, 12 * 60)), "A: lunchtime in the world");
  await A.evaluate(() => (window.__levi.state.stats.money = 200));

  // ---- A: in by key
  const doorA = await toDoor(A);
  check(doorA.ok, `A: the door offers Tuikkuu (${doorA.now})`);
  await A.keyboard.press("KeyE");
  check(!!(await inside(A)), "A: E at the door goes into Tuikkuu");
  const view = await until(
    A,
    () => {
      const L = window.__levi;
      const m = L.interiors.scene.getObjectByName("tuikku-panorama");
      const pano = L.scene.getObjectByName("tuikku")?.userData.pano;
      const img = m?.material.map?.image;
      return (
        m &&
        m.visible !== false &&
        pano?.done &&
        img?.width >= 1024 && { w: img.width, h: img.height, ms: Math.round(pano.ms), syncMs: Math.round(pano.syncMs) }
      );
    },
    null,
    5000,
  );
  check(!!view, `A: the window view is painted and on the glass (${JSON.stringify(view)})`);
  await standIn(A, 0.6, -5.0, 0.35);
  await sleep(1200);
  await shot(A, "view");

  // ---- the food line on the choice wheel, by key
  const food = await A.evaluate((id) => window.__levi.interiors.layout(id).points.find((p) => p.kind === "counter"), ID);
  // facing west, the counter
  await standIn(A, food.x, food.z, Math.PI / 2);
  const fw = await openCounter(A, () => A.keyboard.press("KeyE"), "Self-service", "munkki");
  check(!!fw && fw.labels.length <= 10, `A: E at the food line opens its wheel: ${JSON.stringify(fw?.labels)} ${JSON.stringify(fw?.subs)}`);
  const k = fw ? fw.ids.indexOf("munkki") : -1;
  await shot(A, "order");
  const price = Number(/€(\d+)/.exec(fw?.subs[k] ?? "")?.[1]);
  const m0 = await A.evaluate(() => window.__levi.state.stats.money);
  await A.keyboard.press(`Digit${k + 1}`);
  const m1 = await moneyAfter(A, m0);
  check(m1 === m0 - price, `A: a munkki by key: €${m0} → €${m1} (€${price} on the wheel)`);
  const after = await wheel(A);
  check(after.open && after.ids.includes("munkki"), "A: the wheel stays open after the purchase");
  await A.keyboard.press("Escape");
  await A.keyboard.press("Escape");
  await until(A, () => !window.__levi.choice.info.open, null, 2000);

  // ---- a free chair at a table (the lunch crowd sits at most of them): E from behind it sits down, a step stands up
  const seat = await A.evaluate((id) => {
    const I = window.__levi.interiors,
      lay = I.layout(id);
    const i = lay.seats.findIndex((s, i) => s.type === "chair" && s.z > -6 && s.z < 6 && !I.life.seatsTaken.has(i));
    return { i, s: lay.seats[i] };
  }, ID);
  let sat = false;
  if (seat.s) {
    await standIn(A, seat.s.x + Math.sin(seat.s.yaw) * 0.7, seat.s.z + Math.cos(seat.s.yaw) * 0.7, seat.s.yaw);
    check(!!(await promptIs(A, "Sit down")), `A: behind a free chair the prompt offers it ("${await promptLine(A)}")`);
    await A.keyboard.press("KeyE");
    sat = !!(await until(A, () => window.__levi.state.interior.seat >= 0, null, 3000));
  }
  const at = await A.evaluate(() => ({ ...window.__levi.state.interior }));
  const st = at.seat >= 0 ? await A.evaluate(([id, i]) => window.__levi.interiors.layout(id).seats[i], [ID, at.seat]) : null;
  check(sat && !!st && Math.hypot(at.x - st.x, at.z - st.z) < 0.05, `A: E by a table sits down on a chair (${st?.type} seat ${at.seat}, y ${st?.y})`);
  await A.evaluate(() => {
    const L = window.__levi;
    L.rig.yaw = L.state.interior.yaw + Math.PI * 0.8;
    L.rig.pitch = 0.25;
  });
  await sleep(800);
  await shot(A, "seated");

  // ---- B on a phone, out on the snow: A is inside
  const ctxB = await browser.newContext({ ...devices["iPhone 13 landscape"] });
  const B = watchErrors(await ctxB.newPage());
  await B.goto(`${BASE}/?debug&season=off&wx=calm`);
  await waitTitle(B);
  await startNew(B);
  check(await skipIntro(B, { synthetic: true }), "B: the phone is in the game");
  await B.waitForFunction(() => window.__leviNet?.client.status === "online", null, { timeout: 30000 * SLACK, polling: 50 });
  await worldTo(B, 12 * 60);
  await B.evaluate(() => (window.__levi.state.stats.money = 200));
  const aId = await A.evaluate(() => window.__leviNet.selfId);
  check(!!(await until(B, ([a, id]) => window.__leviNet.remotes.map.get(a)?.cur?.interior === id, [aId, ID], 20000)), "B: A shows as inside Tuikkuu");
  const cdp = await ctxB.newCDPSession(B);
  const tapAt = async (p) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1 }] });
    await sleep(80);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const tapUse = async () => {
    const p = await until(
      B,
      () => {
        const b = document.querySelector(".tc-e");
        const r = b?.getBoundingClientRect();
        return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      },
      null,
      3000,
    );
    if (p) await tapAt(p);
    return !!p;
  };
  const tapSlot = async (i) => {
    const p = await B.evaluate((i) => window.__levi.choice.slotPoint(i), i);
    if (p) await tapAt(p);
  };

  // ---- B: in by touch
  const doorB = await toDoor(B);
  check(doorB.ok, `B: the door offers Tuikkuu (${doorB.now})`);
  check(await tapUse(), "B: the USE button is on screen at the door");
  check(!!(await inside(B)), "B: tapping USE at the door goes into Tuikkuu");
  check(!!(await until(B, (a) => !!window.__levi.interiors.remoteTag(a), aId, 15000)), "B: A is drawn in the room");
  await shot(B, "phone-inside");

  // ---- B: a drink at the bar by touch
  const bar = await B.evaluate((id) => window.__levi.interiors.layout(id).points.find((p) => p.kind === "bar"), ID);
  // facing east, the bar
  await standIn(B, bar.x, bar.z, -Math.PI / 2);
  const bw = await openCounter(B, tapUse, "After-ski bar", "group:beer");
  check(!!bw && bw.ids.includes("group:beer") && bw.ids.includes("group:party"), `B: the bar is a wheel of groups: ${JSON.stringify(bw?.labels)}`);
  const hidden = await until(B, () => [...document.querySelectorAll(".tc-e, .tc-jump")].every((b) => b.getBoundingClientRect().width === 0), null, 2000);
  check(hidden, "B: the touch buttons step aside for the wheel");
  await tapSlot(bw ? bw.ids.indexOf("group:beer") : 0);
  const beers = await until(B, () => window.__levi.choice.info.group === "beer" && window.__levi.choice.info, null, 2000);
  const kb = beers ? beers.ids.indexOf("beer") : -1;
  check(kb >= 0, `B: Beer & cider: ${JSON.stringify(beers?.labels)} ${JSON.stringify(beers?.subs)}`);
  const bp = Number(/€(\d+)/.exec(beers?.subs[kb] ?? "")?.[1]);
  const b0 = await B.evaluate(() => window.__levi.state.stats.money);
  await tapSlot(kb);
  const b1 = await moneyAfter(B, b0);
  check(b1 === b0 - bp, `B: a beer by a tap: €${b0} → €${b1} (€${bp} on the wheel)`);
  check((await wheel(B)).open, "B: the wheel stays open after the purchase");
  // × backs out of Beer & cider to the groups, a second × closes the wheel
  for (let t = 0; t < 2; t++) {
    const x = await B.evaluate(() => {
      const r = document.querySelector(".tc-x")?.getBoundingClientRect();
      return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    });
    if (x) await tapAt(x);
    if (t === 0)
      check(!!(await until(B, () => window.__levi.choice.info.open && !window.__levi.choice.info.group, null, 2000)), "B: × goes back to the bar's groups");
  }
  check(!!(await until(B, () => !window.__levi.choice.info.open, null, 2000)), "B: a second × leaves the bar");

  // ---- A stands up and leaves by key; B sees A gone from the room
  await A.keyboard.down("KeyW");
  await sleep(400);
  await A.keyboard.up("KeyW");
  check(!!(await until(A, () => window.__levi.state.interior.seat < 0, null, 3000)), "A: a step forward stands up");
  const exitA = await A.evaluate((id) => window.__levi.interiors.layout(id).points.find((p) => p.kind === "exit"), ID);
  await standIn(A, exitA.x, exitA.z - 0.6, Math.PI);
  check(!!(await promptIs(A, "Go back outside")), `A: by the door the prompt offers the way out ("${await promptLine(A)}")`);
  await A.keyboard.press("KeyE");
  const outA = await outside(A);
  const posA = await A.evaluate((id) => {
    const v = window.__levi.world.features.venues.find((q) => q.id === id);
    return Math.hypot(window.__levi.state.player.x - v.door[0], window.__levi.state.player.z - v.door[1]);
  }, ID);
  check(!!outA && posA < 4, `A: E at the door goes back outside, by the door (${posA.toFixed(1)} m)`);
  check(!!(await until(B, (a) => !window.__levi.interiors.remoteTag(a), aId, 15000)), "B: A has left the room");

  // ---- B leaves by touch
  const exitB = await B.evaluate((id) => window.__levi.interiors.layout(id).points.find((p) => p.kind === "exit"), ID);
  await standIn(B, exitB.x, exitB.z - 0.6, Math.PI);
  check(!!(await promptIs(B, "Go back outside")), `B: by the door the prompt offers the way out ("${await promptLine(B)}")`);
  await tapUse();
  const outB = await outside(B);
  check(!!outB, "B: USE at the door goes back outside");
  check(!!(await until(B, (a) => window.__leviNet.remotes.map.get(a)?.cur?.interior === "", aId, 15000)), "B: A is out on the snow again");
  checkNoErrors("tuikku A", A);
  checkNoErrors("tuikku B", B);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
