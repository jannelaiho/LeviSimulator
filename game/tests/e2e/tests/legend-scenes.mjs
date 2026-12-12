// The cutscenes of the last four Local Legend givers, one player, offline (src/cutscene): Günther, Veikko, Jouni and
// Raimo each play a first meeting and a finale beside them and skip with a key, and with every arc done the Legend of
// Levi promotion is due and plays.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, watchErrors, checkNoErrors, boot, sleep, skipFlagOff } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const P = watchErrors(await ctx.newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(P, { query: "&lowgfx=1" });
  if (!(await P.evaluate(() => !!window.__levi.legend))) await skipFlagOff(browser, "local_legend");

  const tp = async (x, z) => {
    await P.evaluate(
      ([x, z]) => {
        const L = window.__levi;
        L.commands.push({ type: "teleport", x, z, yaw: 0 });
        L.rig.yaw = 0;
      },
      [x, z],
    );
    await until(P, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 0.6, [x, z], 10000);
    await sleep(500);
  };
  const toGiver = async (g) => {
    const at = await P.evaluate((g) => window.__leviQuests.giverAt(g), g);
    await tp(at.x + 2, at.z + 0.5);
    return at;
  };
  const active = (id) => P.evaluate((id) => (window.__levi.state.quests?.active ?? []).find((r) => r.id === id) ?? null, id);
  const done = (id) => P.evaluate((id) => window.__levi.state.quests?.done?.[id] !== undefined, id);
  const take = async (id) => {
    await P.evaluate((id) => window.__leviQuests.pick(`take:${id}`), id);
    return until(P, (id) => (window.__levi.state.quests?.active ?? []).some((r) => r.id === id), id, 3000);
  };
  /** The waypoint of the quest in focus, once the next frame has set it. */
  const target = () => until(P, () => window.__levi.events.questTarget, null, 4000);
  const hand = async (g) => {
    await toGiver(g);
    await P.evaluate(() => window.__leviQuests.interact(window.__levi.state));
    await sleep(300);
    if (await P.evaluate(() => window.__levi.choice.isOpen)) {
      await P.keyboard.press("Escape");
      await until(P, () => !window.__levi.choice.isOpen, null, 3000);
    }
  };
  const step = (g) => P.evaluate((g) => window.__levi.legend.state().steps[g], g);
  const GIVERS = ["tourist", "sculptor", "herder", "guide"];

  // the scenes
  for (const g of GIVERS) {
    check((await P.evaluate((g) => window.__levi.cutscene.due(g), g)) === `${g}_meet`, `${g}'s first meeting is due`);
    for (const kind of ["meet", "finale"]) {
      await toGiver(g);
      check(await P.evaluate((id) => window.__levi.cutscene.play(id), `${g}_${kind}`), `${g}_${kind} plays`);
      await until(P, () => window.__levi.cutscene.time() > 1, null, 5000);
      const sub = await P.evaluate(() => document.querySelector(".subs")?.innerText ?? "");
      check(sub.length > 5, `${g}_${kind} has a line on the subtitle strip: "${sub}"`);
      if (kind === "finale") check((await P.evaluate(() => window.__leviQuests.cast.length)) === 3, `${g}_finale stands three people in the scene`);
      await until(P, () => window.__levi.cutscene.time() > 0.6, null, 5000);
      await P.keyboard.press("Space");
      check(!!(await until(P, () => window.__levi.cutscene.playing() === null, null, 3000)), `${g}_${kind} skips with a key`);
      await sleep(300);
    }
  }

  // every arc done: the promotion is due at whoever is talked to next
  const FIRST = ["happy_hour", "butt_slide", "lonkero", "ski_pole", "lost_tourist", "carrot", "reindeer", "safari"];
  const SECOND = ["contest", "relay", "carpool", "selfie", "summit_postcard", "still_life", "fence_check", "test_ride"];
  const LAST = ["award_night", "demo_day", "sauna_night", "hotel_inspection", "farewell_night", "gallery_opening", "poro_parade", "campfire_safari"];
  await P.evaluate(
    (ids) => {
      for (const id of ids) window.__levi.legend.finish(id);
    },
    [...FIRST, ...SECOND, ...LAST],
  );
  check((await P.evaluate(() => window.__levi.legend.title().name)) === "Legend of Levi", "all eight arcs make a Legend of Levi");
  await P.evaluate(() => {
    const s = window.__levi.state.legend;
    s.seen = (s.seen ?? []).concat(["tourist_finale"]).filter((v, i, a) => a.indexOf(v) === i);
  });
  check((await P.evaluate(() => window.__levi.cutscene.due("tourist"))) === "legend_promotion", "with every arc done the next talk plays the promotion");
  await toGiver("tourist");
  check(await P.evaluate(() => window.__levi.cutscene.play("legend_promotion")), "the promotion plays");
  await until(P, () => window.__levi.cutscene.time() > 1, null, 5000);
  check((await P.evaluate(() => document.querySelector(".subs")?.innerText ?? "")).length > 5, "the promotion has a line on the strip");
  await until(P, () => window.__levi.cutscene.time() > 0.6, null, 5000);
  await P.keyboard.press("Space");
  check(!!(await until(P, () => window.__levi.cutscene.playing() === null, null, 3000)), "the promotion skips with a key");

  checkNoErrors("legend-scenes", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
