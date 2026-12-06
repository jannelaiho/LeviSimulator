// Interaction marks by the village square: walking up to the Rahaa ATM, the tours kiosk and the SkiBuddy hut shows a
// quiet mark over each, the mark is gone wherever that thing's E prompt shows (at arm's length for the ATM, from
// over 5 m for the hut), never more than a handful show, and all of them vanish while the phone or the wheel is open
// and come back when it closes. The marks are on in every build.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
  await boot(page);
  if (!(await page.evaluate(() => !!window.__levi.marks))) throw new Error("no interaction marks in this build (window.__levi.marks)");
  // short of cash, so the ATM is worth a full-strength mark
  await page.evaluate(() => {
    window.__levi.state.stats.money = 20;
  });
  /** the point of this kind or id nearest the village square */
  const pointNear = (match) =>
    until(
      page,
      (m) => {
        const L = window.__levi;
        const [sx, sz] = L.events.rules.P.square;
        const pts = L.marks.points().filter((p) => p.kind === m || p.id.startsWith(m));
        pts.sort((a, b) => Math.hypot(a.x - sx, a.z - sz) - Math.hypot(b.x - sx, b.z - sz));
        return pts[0] ?? null;
      },
      match,
      20000,
    );
  /** stand d m out from a point, facing it */
  const standOff = (p, d) =>
    page.evaluate(
      ({ p, d }) => {
        const L = window.__levi;
        L.commands.push({ type: "teleport", x: p.x + Math.sin(p.yaw) * d, z: p.z + Math.cos(p.yaw) * d, yaw: p.yaw });
        L.rig.yaw = p.yaw;
      },
      { p, d },
    );
  const markOf = (id, min = 0.5) =>
    until(
      page,
      ({ id, min }) => {
        const m = window.__levi.marks.list().find((q) => q.id === id);
        return m && m.alpha >= min ? m : null;
      },
      { id, min },
      10000,
    );

  const atm = await pointNear("cash");
  const desk = await pointNear("tours:desk");
  check(!!atm && !!desk, `the square has an ATM and the tours kiosk among the marked places (${atm?.id}, ${desk?.id})`);

  // ---- a mark over the ATM from across the way
  await standOff(atm, 10);
  const atmMark = await markOf(atm.id);
  check(!!atmMark, `a mark over the ATM from 10 m (${JSON.stringify(atmMark)})`);
  const many = await page.evaluate(() => window.__levi.marks.list().length);
  check(many >= 1 && many <= 4, `a handful of marks at most (${many})`);
  await shot(page, "atm");

  // ---- the seller's kiosk
  await standOff(desk, 9);
  const deskMark = await markOf(desk.id);
  check(!!deskMark && deskMark.kind === "buy", `a mark over the tours kiosk counter (${JSON.stringify(deskMark)})`);
  await shot(page, "kiosk");

  // ---- the phone covers the game: no marks; closed again: they are back
  await page.keyboard.press("KeyO");
  const phoneUp = await until(page, () => window.__levi.phone.isOpen, null, 5000);
  const gone = await until(
    page,
    () => window.__levi.marks.list().length === 0 && window.__levi.marks.hiddenBy === "menu" && window.__levi.marks.view.count === 0,
    null,
    3000,
  );
  check(!!phoneUp && !!gone, "every mark vanishes while the phone is open");
  await page.keyboard.press("Escape");
  await until(page, () => !window.__levi.phone.isOpen, null, 5000);
  check(!!(await markOf(desk.id)), "the kiosk's mark is back once the phone is closed");

  // ---- the wheel (the tabbed one where it is on, else the old gear wheel) covers the game the same way
  await page.keyboard.press("KeyI");
  const wheelUp = await until(page, () => window.__levi.wheels.isOpen, null, 3000);
  const variant = await page.evaluate(() => window.__levi.wheels.variant);
  const hidden = await until(
    page,
    () => window.__levi.marks.list().length === 0 && window.__levi.marks.hiddenBy === "menu" && window.__levi.marks.view.count === 0,
    null,
    3000,
  );
  check(!!wheelUp && !!hidden, `every mark vanishes while the ${variant === "tabs" ? "tabbed" : "gear"} wheel is open`);
  if (await page.evaluate(() => window.__levi.wheels.isOpen)) await page.keyboard.press("Escape");
  await until(page, () => !window.__levi.wheels.isOpen, null, 3000);
  check(!!(await until(page, (id) => window.__levi.marks.list().some((q) => q.id === id), desk.id, 3000)), "the kiosk's mark is back once the wheel is closed");

  // ---- in reach the prompt takes over and the mark fades out
  await standOff(atm, 1.1);
  const handed = await until(
    page,
    (id) => /Rahaa/.test(document.querySelector(".hud-prompt")?.innerText ?? "") && !window.__levi.marks.list().some((q) => q.id === id),
    atm.id,
    10000,
  );
  check(!!handed, "within reach of the ATM the prompt shows and its mark has faded out");

  // ---- a far-reach thing: the SkiBuddy hut's prompt shows from over 5 m off its counter, and its mark is gone there
  const hut = await pointNear("skis:");
  check(!!hut, `a SkiBuddy hut by the square (${hut?.id})`);
  /** stand d m out from the hut's centre along its counter's facing, facing the hut */
  const offHut = (d) =>
    page.evaluate(
      ({ p, d }) => {
        const L = window.__levi;
        L.commands.push({ type: "teleport", x: p.ax + Math.sin(p.yaw) * d, z: p.az + Math.cos(p.yaw) * d, yaw: p.yaw });
        L.rig.yaw = p.yaw;
      },
      { p: hut, d },
    );
  await offHut(15);
  const hutMark = await markOf(hut.id);
  check(!!hutMark, `a mark over the hut counter from 15 m (${JSON.stringify(hutMark)})`);
  // 1.8 m (the counter) + 5 m: inside its 5.2 m reach, far outside the ATM's
  await offHut(6.8);
  const hutHanded = await until(
    page,
    (id) => /SkiBuddy/.test(document.querySelector(".hud-prompt")?.innerText ?? "") && !window.__levi.marks.list().some((q) => q.id === id),
    hut.id,
    10000,
  );
  check(!!hutHanded, "5 m from the hut's counter its prompt shows and its mark has faded out");
  await shot(page, "hut");
  checkNoErrors("marks", page);
} catch (e) {
  await exception(e);
}
await finish(browser);
