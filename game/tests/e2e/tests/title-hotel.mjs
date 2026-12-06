// "Start at <hotel>" on the title screen, full graphics: a saved trip left far from the hotel resumes at the hotel's
// door with K (money, quests and items as saved), and the other player in the room only ever sees them arrive there;
// refused (shown, K does nothing) while wanted and from a vehicle. Then the same by tap on a phone in landscape.
import { chromium, devices } from "playwright";
import {
  BASE,
  GPU_ARGS,
  SLACK,
  boot,
  check,
  exception,
  finish,
  hudLive,
  shot,
  skipIntro,
  startNew,
  until,
  waitTitle,
  watchErrors,
  checkNoErrors,
} from "../lib.mjs";

/** the hotel's door (world data spawn "village"): where a new trip starts */
const HOTEL = { x: -1433.3, z: -1826.6 };
/** far from it: the Front Slope base (spawn "frontslope"), ~235 m away */
const FAR = { x: -1415.4, z: -1592.9 };

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const atHotel = (h) => {
    const p = window.__levi?.state?.player;
    return !!p && Math.hypot(p.x - h.x, p.z - h.z) < 3;
  };
  /** in game: walk away to FAR, then back to the title by the "Switch character" path (it saves) */
  const leaveFarAndQuit = async (page, edit = "") => {
    await page.evaluate((f) => window.__levi.commands.push({ type: "teleport", x: f.x, z: f.z }), FAR);
    check(
      !!(await until(page, (f) => Math.hypot(window.__levi.state.player.x - f.x, window.__levi.state.player.z - f.z) < 10, FAR, 10000)),
      "walked off far from the hotel",
    );
    await quit(page, edit);
  };
  const quit = (page, edit) =>
    page.evaluate((e) => {
      const s = window.__levi.state;
      if (e === "wanted")
        s.wanted = {
          phase: "search",
          level: 1,
          unseen: 2,
          lx: s.player.x,
          lz: s.player.z,
          t: 1,
          reason: "test",
          driveHeat: 0,
          msgCd: 0,
          liftMsg: false,
          handoff: null,
          arrests: 0,
        };
      if (e === "vehicle") {
        s.wanted = undefined;
        if (s.brawl) s.brawl.heat = 0;
        s.player.mode = "drive";
      }
      window.__leviProfiles.onQuit();
    }, edit);
  const saved = (page) => page.evaluate(() => JSON.parse(window.__leviProfiles.activeSave()));
  const entry = (page) =>
    page.evaluate(() => {
      const b = document.querySelector(".title.show .pf-hotel");
      return b ? { text: b.textContent.trim(), disabled: b.disabled } : null;
    });

  // ---- A: a trip left far away
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const A = watchErrors(await ctxA.newPage());
  await A.goto(`${BASE}/?debug&season=off&wx=calm`);
  await waitTitle(A);
  check(!(await entry(A)), "no hotel entry before there is a saved trip (a new one starts there anyway)");
  await startNew(A);
  check(await skipIntro(A), "A in the game");
  await A.waitForFunction(() => window.__leviNet?.client.status === "online", null, { timeout: 30000 * SLACK });
  const nickA = await A.evaluate(() => window.__leviNet.id.nick);
  await A.evaluate(() => (window.__levi.state.stats.money = 432));
  await leaveFarAndQuit(A);
  // ---- B: someone in the room when A comes back (alone before, so no arrival taxi took A to them)
  const B = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await boot(B, { online: true });
  // a fresh visit: reload, the title, the hotel entry
  await A.reload();
  await waitTitle(A);
  const e1 = await entry(A);
  check(!!e1 && !e1.disabled && /Start at Sokkelo Hotel Levi/.test(e1.text), `the title offers the hotel start ("${e1?.text}")`);
  await shot(A, "1_title");
  const save = await saved(A);
  check(Math.hypot(save.player.x - FAR.x, save.player.z - FAR.z) < 10, "the save is far from the hotel");

  // B watches where A shows up
  // (only A's new connection: the one from before the reload may linger a moment)
  await B.evaluate((nick) => {
    const old = new Set(window.__leviNet.remotes.map.keys());
    window.__seenA = [];
    window.__seenTimer = setInterval(() => {
      for (const [id, r] of window.__leviNet.remotes.map) if (!old.has(id) && r.nick === nick && r.cur) window.__seenA.push([r.cur.x, r.cur.z]);
    }, 100);
  }, nickA);
  // the camera on every frame once the title is gone: it must start at the hotel, not swoop in from the save
  await A.evaluate(() => {
    window.__camLog = [];
    const tick = () => {
      if (!document.querySelector(".title.show")) {
        const c = window.__levi.camera.position;
        window.__camLog.push([c.x, c.z]);
      }
      if (window.__camLog.length < 60) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await A.keyboard.press("KeyK");
  check(!!(await until(A, hudLive, null, 30000)), "K starts the trip");
  check(!!(await until(A, atHotel, HOTEL, 10000)), "A stands at the hotel's door");
  const cams = (await until(A, () => (window.__camLog.length >= 60 ? window.__camLog : null), null, 15000)) ?? [];
  const far = Math.max(...cams.map(([x, z]) => Math.hypot(x - HOTEL.x, z - HOTEL.z)));
  check(cams.length >= 60 && far < 25, `the camera starts at the hotel, no swoop from the save (farthest of ${cams.length} frames: ${far.toFixed(1)} m)`);
  await shot(A, "2_at_hotel");
  const now = await A.evaluate(() => ({
    money: window.__levi.state.stats.money,
    quests: JSON.stringify(window.__levi.state.quests ?? null),
    carry: JSON.stringify(window.__levi.state.carry ?? null),
    mode: window.__levi.state.player.mode,
  }));
  check(now.money === save.stats.money && now.money === 432, `money as saved (€${now.money})`);
  check(now.quests === JSON.stringify(save.quests ?? null) && now.carry === JSON.stringify(save.carry ?? null), "quests and what you carry as saved");
  check(now.mode === "walk", "on foot");
  const seen = await until(B, () => (window.__seenA.length > 5 ? window.__seenA : null), null, 30000);
  await B.evaluate(() => clearInterval(window.__seenTimer));
  const nearHotel = (seen ?? []).every(([x, z]) => Math.hypot(x - HOTEL.x, z - HOTEL.z) < 60);
  check(!!seen && nearHotel, `B sees A only at the hotel (${seen?.length ?? 0} sightings)`);

  // ---- refused while wanted, then from a vehicle
  await quit(A, "wanted");
  await waitTitle(A);
  const e2 = await entry(A);
  check(!!e2 && e2.disabled && /poliisi/.test(e2.text), `wanted: refused with its reason ("${e2?.text}")`);
  await A.keyboard.press("KeyK");
  await A.waitForTimeout(1500);
  check(!(await A.evaluate(hudLive)) && !!(await A.$(".title.show")), "wanted: K does nothing, still on the title");
  await shot(A, "3_refused_wanted");
  await A.click(".pf-acts [data-k=play]");
  check(!!(await until(A, hudLive, null, 30000)), "Continue still works");
  await quit(A, "vehicle");
  await waitTitle(A);
  const e3 = await entry(A);
  check(!!e3 && e3.disabled && /vehicle/.test(e3.text), `in a vehicle: refused ("${e3?.text}")`);
  await A.keyboard.press("KeyK");
  await A.waitForTimeout(1500);
  check(!(await A.evaluate(hudLive)), "in a vehicle: K does nothing");
  checkNoErrors("A", A);
  checkNoErrors("B", B);

  // ---- phone, landscape: by tap
  const ctxP = await browser.newContext({ ...devices["iPhone 13 landscape"] });
  const P = watchErrors(await ctxP.newPage());
  await P.goto(`${BASE}/?debug&season=off&wx=calm`);
  await waitTitle(P);
  await startNew(P);
  check(await skipIntro(P, { synthetic: true }), "phone: in the game");
  await leaveFarAndQuit(P);
  // a returning player: a fresh page load (Switch character leaves the touch buttons drawn over the title)
  await P.reload();
  await waitTitle(P);
  const e4 = await entry(P);
  check(!!e4 && !e4.disabled, "phone: the hotel entry is on the title");
  await shot(P, "4_phone_title");
  await P.tap(".pf-hotel");
  check(!!(await until(P, hudLive, null, 30000)), "phone: a tap starts the trip");
  check(!!(await until(P, atHotel, HOTEL, 10000)), "phone: at the hotel's door");
  checkNoErrors("phone", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
