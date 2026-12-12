// The last four Local Legend arcs, one player, offline (src/legend): Günther, Veikko, Jouni and Raimo. Each giver's
// first meeting and finale scene plays beside them and skips, each arc's solo middle step and finale quest can be
// taken and finished by one player, the favours land in the wardrobe, and the last finale leads on to the Legend of
// Levi promotion.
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

  // Günther: lost_tourist is credited, the postcard is the solo second step
  await P.evaluate(() => window.__levi.legend.finish("lost_tourist"));
  check(!!(await take("summit_postcard")), "Postcard from the top can be taken");
  const summit = await target();
  check(!!summit && /summit/i.test(summit.label), `it points at the summit: ${JSON.stringify(summit)}`);
  await tp(summit.x, summit.z);
  check(
    !!(await until(P, () => (window.__levi.state.quests.active.find((r) => r.id === "summit_postcard") ?? {}).step === 1, null, 4000)),
    "reaching the summit moves it on",
  );
  await hand("tourist");
  check(await until(P, () => window.__levi.state.quests.done.summit_postcard !== undefined, null, 4000), "telling Günther completes it");
  check((await step("tourist")) === 2, "that is step 2 of Günther's arc");

  // Veikko: the carrot is credited, standing still beside him is the solo second step
  await P.evaluate(() => window.__levi.legend.finish("carrot"));
  check(!!(await take("still_life")), "Still life, standing can be taken");
  await toGiver("sculptor");
  check(!!(await until(P, () => window.__levi.state.quests.done.still_life !== undefined, null, 25000)), "standing still beside Veikko completes it");
  check((await step("sculptor")) === 2, "that is step 2 of Veikko's arc");

  // Jouni: the fence posts
  await P.evaluate(() => window.__levi.legend.finish("reindeer"));
  check(!!(await take("fence_check")), "The long fence can be taken");
  for (let i = 0; i < 3; i++) {
    const t = await target();
    check(!!t && /post/i.test(t.label), `post ${i + 1} is marked: ${JSON.stringify(t)}`);
    await tp(t.x, t.z);
    await until(P, (n) => (window.__levi.state.quests.active.find((r) => r.id === "fence_check") ?? {}).n >= n, i + 1, 4000);
  }
  await hand("herder");
  check(await until(P, () => window.__levi.state.quests.done.fence_check !== undefined, null, 4000), "reporting to Jouni completes it");
  check((await step("herder")) === 2, "that is step 2 of Jouni's arc");

  // Raimo: the test ride is cleared by the metres on skis or a snowmobile
  await P.evaluate(() => window.__levi.legend.finish("safari"));
  check(!!(await take("test_ride")), "Safari test ride can be taken");
  await P.evaluate(() => {
    window.__levi.state.quests.active.find((r) => r.id === "test_ride").n = 400;
  });
  check(!!(await until(P, () => window.__levi.state.quests.done.test_ride !== undefined, null, 4000)), "enough clean metres complete it");
  check((await step("guide")) === 2, "that is step 2 of Raimo's arc");

  // all four are Regular-level now (8 steps): the finales are offered and can be finished alone
  check((await P.evaluate(() => window.__levi.legend.standing())) >= 8, "eight steps are standing 8");

  // Günther: walk to the Areena, then stand with him
  check(!!(await take("farewell_night")), "Farewell night can be taken");
  const dest = await target();
  await P.evaluate((d) => {
    const r = window.__levi.state.quests.active.find((q) => q.id === "farewell_night");
    r.x = d.x;
    r.z = d.z;
  }, dest);
  await tp(dest.x + 1.5, dest.z);
  check(
    !!(await until(P, () => (window.__levi.state.quests.active.find((r) => r.id === "farewell_night") ?? {}).step === 1, null, 4000)),
    "Günther arriving starts the photo",
  );
  check(!!(await until(P, () => window.__levi.state.quests.done.farewell_night !== undefined, null, 15000)), "standing still next to him finishes it");
  check((await step("tourist")) === 3, "Günther's arc is done");

  // Veikko: three critics, then the unveiling
  check(!!(await take("gallery_opening")), "Gallery opening can be taken");
  for (let i = 0; i < 3; i++) {
    const t = await target();
    await tp(t.x, t.z);
    await until(P, (n) => (window.__levi.state.quests.active.find((r) => r.id === "gallery_opening") ?? {}).n >= n, i + 1, 4000);
  }
  check((await active("gallery_opening"))?.step === 1, "three critics found, back to Veikko");
  await toGiver("sculptor");
  const unveiled = await until(P, () => window.__levi.state.quests.done.gallery_opening !== undefined, null, 25000);
  check(
    !!unveiled,
    `standing beside Veikko finishes the unveiling: ${JSON.stringify(await P.evaluate(() => ({ run: window.__levi.state.quests.active.find((r) => r.id === "gallery_opening"), p: window.__levi.state.player.mode, giver: window.__leviQuests.giverAt("sculptor"), at: [window.__levi.state.player.x, window.__levi.state.player.z] })))}`,
  );
  check((await step("sculptor")) === 3, "Veikko's arc is done");

  // Jouni: Rudolf-Pekka to the village and home
  check(!!(await take("poro_parade")), "Poro parade can be taken");
  const village = await target();
  await P.evaluate((v) => {
    const r = window.__levi.state.quests.active.find((q) => q.id === "poro_parade");
    r.n = 100;
    r.x = v.x;
    r.z = v.z;
  }, village);
  await tp(village.x + 1.5, village.z);
  check(
    !!(await until(P, () => (window.__levi.state.quests.active.find((r) => r.id === "poro_parade") ?? {}).step === 1, null, 4000)),
    "the reindeer in the village moves it on",
  );
  const jouni = await toGiver("herder");
  await P.evaluate((g) => {
    const r = window.__levi.state.quests.active.find((q) => q.id === "poro_parade");
    r.x = g.x;
    r.z = g.z;
  }, jouni);
  check(!!(await until(P, () => window.__levi.state.quests.done.poro_parade !== undefined, null, 5000)), "bringing him home finishes it");
  check((await step("herder")) === 3, "Jouni's arc is done");

  // Raimo: the camp, then the fire
  check(!!(await take("campfire_safari")), "Campfire safari can be taken");
  const camp = await target();
  await tp(camp.x + 1, camp.z);
  check(!!(await until(P, () => window.__levi.state.quests.done.campfire_safari !== undefined, null, 25000)), "ten seconds by the fire finishes it");
  check((await step("guide")) === 3, "Raimo's arc is done");

  const favours = await P.evaluate(() =>
    ["legend_souvenir_hat", "legend_sculptor_smock", "legend_herder_coat", "legend_safari_suit"].map((id) => window.__levi.state.prog?.unlocked?.includes(id)),
  );
  check(favours.every(Boolean), `all four favours are in the wardrobe: ${JSON.stringify(favours)}`);

  // the other four arcs done: the finale of the last arc leads to the promotion at whoever is talked to next
  await P.evaluate(() => {
    for (const id of [
      "happy_hour",
      "contest",
      "award_night",
      "butt_slide",
      "relay",
      "demo_day",
      "lonkero",
      "carpool",
      "sauna_night",
      "ski_pole",
      "selfie",
      "hotel_inspection",
    ])
      window.__levi.legend.finish(id);
  });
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

  checkNoErrors("legend-arcs", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
