// Local Legend, one player, offline (src/legend): Jonna greets a new player with step 1 of her arc and tags its
// quest on her wheel, keeps Award night back until the player is a Regular, then offers it; the Profile sheet lists
// the Locals; finishing the arc grants staff prices at her bar, and the progress is in the save. Cutscenes
// (src/cutscene): the first talk plays Jonna's first meeting and the first talk after her arc plays the finale; a key
// skips each, the camera comes back where it was and her wheel opens; a stumble cuts a scene short; the Locals list
// replays a seen scene.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, watchErrors, checkNoErrors, boot, sleep, skipFlagOff } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const P = watchErrors(await ctx.newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(P, { query: "&lowgfx=1" });
  if (!(await P.evaluate(() => !!window.__levi.legend))) await skipFlagOff(browser, "local_legend");

  const prompt = () => P.evaluate(() => (document.querySelector(".hud-prompt")?.innerText ?? "").replace(/\s+/g, " "));
  const toJonna = async () => {
    const g = await P.evaluate(() => window.__leviQuests.giverAt("bartender"));
    await P.evaluate((g) => {
      const L = window.__levi,
        yaw = Math.atan2(2, 0.5);
      L.commands.push({ type: "teleport", x: g.x + 2, z: g.z + 0.5, yaw });
      L.rig.yaw = yaw;
    }, g);
    await until(P, (g) => Math.hypot(window.__levi.state.player.x - g.x - 2, window.__levi.state.player.z - g.z - 0.5) < 0.5, g, 10000);
    await sleep(800);
  };
  const camera = () =>
    P.evaluate(() => {
      const c = window.__levi.camera;
      return { p: c.position.toArray(), q: c.quaternion.toArray(), fov: c.fov };
    });
  const moved = (a, b) => {
    const d = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]);
    const dot = Math.abs(a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3]);
    return { d, deg: (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI, fov: Math.abs(a.fov - b.fov) };
  };
  /** The camera once it has stopped easing after a teleport or a closed wheel. */
  const steady = async () => {
    let a = await camera();
    for (let i = 0; i < 25; i++) {
      await sleep(200);
      const b = await camera();
      const m = moved(a, b);
      if (m.d < 0.005 && m.deg < 0.1) return b;
      a = b;
    }
    return a;
  };
  const playing = () => P.evaluate(() => window.__levi.cutscene.playing());
  /** Waits out the grace time of the scene that is playing, then skips it with a key. */
  const skipScene = async () => {
    await until(P, () => window.__levi.cutscene.time() > 0.6, null, 5000);
    await P.keyboard.press("Space");
    return until(P, () => window.__levi.cutscene.playing() === null, null, 3000);
  };
  /** Checks a scene took the camera and showed the letterbox, skips it and checks the camera came back. */
  const sceneThenSkip = async (id, before) => {
    check(await until(P, (id) => window.__levi.cutscene.playing() === id, id, 3000), `talking to Jonna plays ${id}`);
    await until(P, () => window.__levi.cutscene.time() > 1, null, 5000);
    const look = await P.evaluate(() => ({
      bars: document.querySelector(".cs")?.classList.contains("on"),
      hud: getComputedStyle(document.querySelector(".ui")).visibility,
      sub: document.querySelector(".subs")?.innerText ?? "",
    }));
    check(look.bars && look.hud === "hidden", `the letterbox shows and the HUD steps aside: ${JSON.stringify(look)}`);
    check(/Jonna|Judge/.test(look.sub), `the line is on the subtitle strip: "${look.sub}"`);
    const during = await camera();
    check(moved(before, during).d > 0.5, `the scene has the camera: ${JSON.stringify(moved(before, during))}`);
    check(!!(await skipScene()), "a key skips it");
    check(await P.evaluate(() => !document.documentElement.classList.contains("cutscene")), "the HUD is back");
  };
  // E beside Jonna's bar door must talk to Jonna, not the outdoor bar counter or a passer-by.
  const openJonna = async (want, scene) => {
    await toJonna();
    const before = await camera();
    await P.keyboard.press("KeyE");
    if (scene) await sceneThenSkip(scene, before);
    return until(P, (want) => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes(want) && window.__levi.choice.info, want, 5000);
  };
  const closeWheel = async () => {
    await P.keyboard.press("Escape");
    await until(P, () => !window.__levi.choice.isOpen, null, 3000);
  };

  check((await P.evaluate(() => window.__levi.legend.title().name)) === "Day-tripper", "a new player is a Day-tripper");

  check((await P.evaluate(() => window.__levi.cutscene.due("bartender"))) === "bartender_meet", "a new player has Jonna's first meeting due");
  const first = await openJonna("ask:happy_hour", "bartender_meet");
  check((await P.evaluate(() => window.__levi.state.legend.seen)).includes("bartender_meet"), "the first meeting is saved as seen");
  check(!!first, `Jonna's wheel offers Happy hour survivor: ${JSON.stringify(first?.ids)}`);
  const hh = first ? first.ids.indexOf("ask:happy_hour") : -1;
  check(hh >= 0 && first.subs[hh].startsWith("★ Jonna's story 1/3"), `its entry is tagged as step 1: "${first?.subs[hh]}"`);
  await until(P, () => /Golden Lonkero/.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 3000);
  check(/Golden Lonkero/.test(await prompt()), `Jonna's greeting is her arc line: "${await prompt()}"`);
  check(!first?.ids.includes("ask:award_night"), "Award night is not offered to a Day-tripper");
  if (hh >= 0) {
    await P.keyboard.press(`Digit${hh + 1}`);
    await until(P, () => window.__levi.choice.info.ids.includes("take:happy_hour"), null, 3000);
    await P.keyboard.press("Digit1");
    await until(P, () => (window.__levi.state.quests?.active ?? []).some((r) => r.id === "happy_hour"), null, 3000);
    // finish it through the quest's own tick at happy hour, so the real pay-out path advances the arc
    await P.evaluate(() => {
      const s = window.__levi.state;
      s.time = Math.floor(s.time / 1440) * 1440 + 16 * 60;
      s.quests.active.find((r) => r.id === "happy_hour").n = 5;
    });
    const paid = await until(P, () => !(window.__levi.state.quests?.active ?? []).some((r) => r.id === "happy_hour"), null, 5000);
    check(!!paid, "Happy hour survivor completes");
    const toast = await until(
      P,
      () => [...document.querySelectorAll(".toasts .toast")].map((e) => e.textContent).find((t) => /Quest complete: Happy hour/.test(t)),
      null,
      3000,
    );
    check(/★ Jonna's story 1\/3\./.test(toast ?? ""), `the quest-complete toast carries the story step: "${toast}"`);
    check((await P.evaluate(() => window.__levi.legend.standing())) === 1, "finishing the quest gives standing 1");
  }
  if (await P.evaluate(() => window.__levi.choice.isOpen)) await closeWheel();

  await P.evaluate(() => {
    for (const id of ["contest", "butt_slide"]) window.__levi.legend.finish(id);
  });

  check((await P.evaluate(() => window.__levi.legend.standing())) === 3, "three steps give standing 3");
  check((await P.evaluate(() => window.__levi.legend.title().name)) === "Regular", "standing 3 makes a Regular");

  const finale = await openJonna("ask:award_night", null);
  check((await playing()) === null, "the first meeting plays only once");
  check(!!finale, `a Regular with Jonna's first two steps is offered Award night: ${JSON.stringify(finale?.ids)}`);
  const an = finale ? finale.ids.indexOf("ask:award_night") : -1;
  check(an >= 0 && finale.subs[an].startsWith("★ Jonna's story 3/3"), `Award night is tagged as the finale: "${finale?.subs[an]}"`);
  if (an >= 0) {
    await P.keyboard.press(`Digit${an + 1}`);
    await until(P, () => window.__levi.choice.info.ids.includes("take:award_night"), null, 3000);
    await P.keyboard.press("Digit1");
    const took = await until(P, () => (window.__levi.state.quests?.active ?? []).some((r) => r.id === "award_night"), null, 3000);
    check(!!took, "Award night can be accepted");
    const target = await until(P, () => window.__levi.events.questTarget, null, 3000);
    check(!!target, `Award night sets a waypoint: ${JSON.stringify(target)}`);
  }

  const sheet = await P.evaluate(() => {
    const div = document.createElement("div");
    window.__leviProfiles.renderSheet(div, window.__levi.state);
    return div.innerText.replace(/\s+/g, " ");
  });
  check(/Locals/.test(sheet) && /Regular · standing 3/.test(sheet), `the Profile sheet lists the Locals: "${sheet.slice(0, 160)}"`);
  check(/Jonna \(bartender\)/.test(sheet) && /●●○/.test(sheet), "Jonna's row shows two of three pips");

  await P.evaluate(() => window.__levi.legend.finish("award_night"));
  const after = await P.evaluate(() => {
    const L = window.__levi,
      s = L.state;
    const bar = L.world.features.venues.find((v) => v.id === s.legend.bar);
    return { steps: s.legend.steps.bartender, bar: bar?.kind, standing: L.legend.standing() };
  });
  check(after.steps === 3 && after.standing === 4, `Award night finishes Jonna's arc: ${JSON.stringify(after)}`);
  check(after.bar === "bar", "staff prices are tied to a bar");
  const saved = await P.evaluate(() => JSON.parse(JSON.stringify(window.__levi.state)).legend?.steps?.bartender);
  check(saved === 3, "the arc is in the saved state");

  if (await P.evaluate(() => window.__levi.choice.isOpen)) await closeWheel();
  check((await P.evaluate(() => window.__levi.cutscene.due("bartender"))) === "bartender_finale", "the finale is due once the arc is done");
  await openJonna("bye", "bartender_finale");
  check((await P.evaluate(() => window.__leviQuests.cast.length)) === 3, "the three judges stand in the finale");
  if (await P.evaluate(() => window.__levi.choice.isOpen)) await closeWheel();

  // a skipped scene hands the camera back exactly (no wheel opens here to turn it towards Jonna)
  await toJonna();
  const still = await steady();
  check(await P.evaluate(() => window.__levi.cutscene.play("bartender_meet")), "the debug handle plays a scene by id");
  await until(P, () => window.__levi.cutscene.time() > 1, null, 5000);
  check(moved(still, await camera()).d > 0.5, "the replayed scene has the camera");
  check(!!(await skipScene()), "a key skips it");
  await sleep(300);
  const back = moved(still, await camera());
  check(back.d < 0.05 && back.deg < 1 && back.fov < 0.01, `the camera is handed back: ${JSON.stringify(back)}`);

  // a stumble cuts a scene short, hands the camera back and opens no wheel
  await toJonna();
  const calm = await steady();
  check(await P.evaluate(() => window.__levi.cutscene.play("instructor_meet")), "Pirjo's first meeting plays");
  await until(P, () => window.__levi.cutscene.time() > 0.8, null, 5000);
  await P.evaluate(() => {
    window.__levi.state.player.trip = { t: 0, dur: 0.6, ang: 0 };
  });
  check(await until(P, () => window.__levi.cutscene.playing() === null, null, 3000), "a stumble ends the scene");
  await until(P, () => !window.__levi.state.player.trip, null, 5000);
  await sleep(400);
  check(!(await P.evaluate(() => window.__levi.choice.isOpen)), "an interrupted scene opens no wheel");
  const cut = moved(calm, await camera());
  check(cut.deg < 2 && cut.fov < 0.01, `the camera is handed back after an interruption: ${JSON.stringify(cut)}`);

  // the Locals list replays the finale beside Jonna
  await toJonna();
  await P.evaluate(() => {
    const div = document.createElement("div");
    div.id = "replay-test";
    document.body.append(div);
    window.__leviProfiles.renderSheet(div, window.__levi.state);
  });
  check(await P.evaluate(() => !!document.querySelector('#replay-test [data-replay="bartender_finale"]')), "Jonna's row offers the finale again");
  await P.evaluate(() => document.querySelector('#replay-test [data-replay="bartender_finale"]').click());
  check(await until(P, () => window.__levi.cutscene.playing() === "bartender_finale", null, 3000), "the replay button plays it");
  check(!!(await skipScene()), "the replay skips like any scene");
  await P.evaluate(() => document.getElementById("replay-test")?.remove());

  // Teemu's and Sanna's arcs: finales open for a Regular, the new finale quests can be taken, and the settings switch
  // keeps a first meeting from playing until it is switched back on
  await P.evaluate(() => {
    for (const id of ["lonkero", "carpool", "ski_pole", "selfie"]) window.__levi.legend.finish(id);
  });
  for (const [giver, finale, quest] of [
    ["teemu", "ask:sauna_night", "sauna_night"],
    ["reception", "ask:hotel_inspection", "hotel_inspection"],
  ]) {
    const stand = async () => {
      const g = await P.evaluate((id) => window.__leviQuests.giverAt(id), giver);
      await P.evaluate((g) => {
        const L = window.__levi,
          yaw = Math.atan2(2, 0.5);
        L.commands.push({ type: "teleport", x: g.x + 2, z: g.z + 0.5, yaw });
        L.rig.yaw = yaw;
      }, g);
      await until(P, (g) => Math.hypot(window.__levi.state.player.x - g.x - 2, window.__levi.state.player.z - g.z - 0.5) < 0.5, g, 10000);
      await sleep(800);
    };
    check((await P.evaluate((g) => window.__levi.cutscene.due(g), giver)) === `${giver}_meet`, `${giver}'s first meeting is due`);
    await P.evaluate(() => window.__levi.cutscene.setEnabled(false));
    await stand();
    await P.keyboard.press("KeyE");
    const wheel = await until(P, (f) => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes(f) && window.__levi.choice.info, finale, 5000);
    check(!!wheel && (await playing()) === null, `with cutscenes off ${giver}'s wheel opens at once: ${JSON.stringify(wheel?.ids)}`);
    check(!(await P.evaluate((g) => (window.__levi.state.legend.seen ?? []).includes(`${g}_meet`), giver)), "a skipped meeting is not marked seen");
    await closeWheel();
    await P.evaluate(() => window.__levi.cutscene.setEnabled(true));
    await P.keyboard.press("KeyE");
    check(await until(P, (g) => window.__levi.cutscene.playing() === `${g}_meet`, giver, 3000), `switched back on, ${giver}'s first meeting plays`);
    check(!!(await skipScene()), "and skips with a key");
    const offered = await until(P, (f) => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes(f), finale, 5000);
    check(!!offered, `${giver} offers ${quest}`);
    await closeWheel();
    await P.evaluate((q) => window.__levi.legend.finish(q), quest);
    check((await P.evaluate((g) => window.__levi.legend.state().steps[g], giver)) === 3, `${quest} finishes ${giver}'s arc`);
  }
  check(
    await P.evaluate(() => ["legend_mokki_hat", "legend_concierge_scarf"].every((id) => window.__levi.state.prog?.unlocked?.includes(id))),
    "both new favours are in the wardrobe",
  );

  checkNoErrors("legend", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
