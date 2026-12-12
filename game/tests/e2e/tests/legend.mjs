// Local Legend, one player, offline (src/legend): Jonna greets a new player with step 1 of her arc and tags its
// quest on her wheel, keeps Award night back until the player is a Regular, then offers it; the Profile sheet lists
// the Locals; finishing the arc grants staff prices at her bar, and the progress is in the save.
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
  // Talks to Jonna through the quest system: beside her bar door E can also mean the door or a passer-by.
  const openJonna = async (want) => {
    await toJonna();
    await P.evaluate(() => window.__leviQuests.interact(window.__levi.state));
    return until(P, (want) => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes(want) && window.__levi.choice.info, want, 5000);
  };
  const closeWheel = async () => {
    await P.keyboard.press("Escape");
    await until(P, () => !window.__levi.choice.isOpen, null, 3000);
  };

  check((await P.evaluate(() => window.__levi.legend.title().name)) === "Day-tripper", "a new player is a Day-tripper");

  const first = await openJonna("ask:happy_hour");
  check(!!first, `Jonna's wheel offers Happy hour survivor: ${JSON.stringify(first?.ids)}`);
  const hh = first ? first.ids.indexOf("ask:happy_hour") : -1;
  check(hh >= 0 && first.subs[hh].startsWith("★ Jonna's story 1/3"), `its entry is tagged as step 1: "${first?.subs[hh]}"`);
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

  const finale = await openJonna("ask:award_night");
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

  checkNoErrors("legend", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
