// The choice wheel by key and by touch: a quest giver's pitch goes on the prompt line, the wheel offers Accept or
// Not now, a blocked Accept is answered on the prompt line, and accepting starts the quest; a bar's counter is a
// wheel of groups, a drink bought by key and by touch and the same again, greyed out when the money runs short.
import { chromium, devices } from "playwright";
import { GPU_ARGS, check, exception, finish, until, shot, watchErrors, checkNoErrors, boot, waitTitle, startNew, skipIntro, BASE, sleep } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const info = (P) => P.evaluate(() => window.__levi.choice.info);
const prompt = (P) => P.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
/** stand next to a quest giver, facing them */
const toGiver = async (P, id) => {
  const g = await P.evaluate((id) => window.__leviQuests.giverAt(id), id);
  await P.evaluate((g) => {
    const L = window.__levi,
      yaw = Math.atan2(2, 0.5);
    L.commands.push({ type: "teleport", x: g.x + 2, z: g.z + 0.5, yaw });
    L.rig.yaw = yaw;
  }, g);
  await until(P, (g) => Math.hypot(window.__levi.state.player.x - g.x - 2, window.__levi.state.player.z - g.z - 0.5) < 0.5, g, 10000);
  await sleep(1200); // the E prompt settles on the giver
};
/** into a bar with a walk-in interior, standing at its counter */
const toBar = async (P) => {
  const v = await P.evaluate(() => {
    const L = window.__levi;
    const v = L.world.features.venues.find((q) => q.kind === "bar" && L.interiors.entry(q.id));
    return v && { id: v.id, door: v.door };
  });
  if (!v) return false;
  await P.evaluate((v) => window.__levi.commands.push({ type: "teleport", x: v.door[0], z: v.door[1] }), v);
  await until(P, (v) => Math.hypot(window.__levi.state.player.x - v.door[0], window.__levi.state.player.z - v.door[1]) < 4, v, 5000);
  await P.evaluate((id) => window.__levi.interiors.requestEnter(id), v.id);
  const inside = await until(P, (id) => window.__levi.state.interior?.id === id && window.__levi.state.player.mode === "inside", v.id, 15000);
  await P.evaluate(() => {
    const L = window.__levi;
    const it = L.state.interior;
    const pt = L.interiors.layout(it.id).points.find((p) => p.kind === "bar");
    it.x = pt.x;
    it.z = pt.z;
    L.state.stats.money = 100;
    L.state.time = Math.floor(L.state.time / 1440) * 1440 + 13 * 60; // before happy hour: list prices
  });
  return !!inside;
};
/** money after the sim has run a purchase (or the same after `ms`) */
const moneyAfter = (P, m0, ms = 3000) => until(P, (m0) => window.__levi.state.stats.money < m0 && window.__levi.state.stats.money, m0, ms);
const questOn = (P, id) => P.evaluate((id) => (window.__levi.state.quests?.active ?? []).some((r) => r.id === id), id);
try {
  // ---------------------------------------------------------------- desktop, by key
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const P = watchErrors(await ctx.newPage());
    await P.routeWebSocket(/.*/, (ws) => ws.close());
    await boot(P);
    await toGiver(P, "instructor");
    await P.keyboard.press("KeyE");
    const main = await until(
      P,
      () => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes("ask:black_run") && window.__levi.choice.info,
      null,
      4000,
    );
    check(!!main, `a tap of E opens Pirjo's wheel: ${JSON.stringify(main?.labels)}`);
    check(/Pirjo/.test(await prompt(P)), `her greeting is on the prompt line: "${await prompt(P)}"`);
    const i = main ? main.ids.indexOf("ask:black_run") : 0;
    await P.keyboard.press(`Digit${i + 1}`);
    const offer = await until(P, () => window.__levi.choice.info.ids.includes("take:black_run") && window.__levi.choice.info, null, 3000);
    check(!!offer && offer.labels.join() === "Accept,Not now", `the offer: ${JSON.stringify(offer?.labels)} (${offer?.subs[0]})`);
    const pitch = await until(
      P,
      () => /black run/i.test(document.querySelector(".hud-prompt")?.innerText ?? "") && document.querySelector(".hud-prompt").innerText,
      null,
      2000,
    );
    check(!!pitch, `the pitch is on the prompt line: "${pitch || (await prompt(P))}"`);
    // no skis: she answers on the prompt line and the offer stays up
    await P.evaluate(() => (window.__levi.state.stats.hasSkis = false));
    await P.keyboard.press("Digit1");
    const no = await until(P, () => /Skis first/.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 2000);
    const still = await info(P);
    check(
      !!no && still.open && still.ids.includes("take:black_run") && !(await questOn(P, "black_run")),
      "without skis, Accept gets her answer on the prompt line and the offer stays",
    );
    await P.evaluate(() => (window.__levi.state.stats.hasSkis = true));
    await shot(P, "quest-offer");
    await P.keyboard.press("Escape");
    check(!!(await until(P, () => window.__levi.choice.info.ids.includes("ask:black_run"), null, 2000)), "Esc goes back to her list");
    await P.keyboard.press(`Digit${i + 1}`);
    await until(P, () => window.__levi.choice.info.ids.includes("take:black_run"), null, 3000);
    // move the highlight with S, then commit with E
    await P.keyboard.press("KeyS");
    check((await info(P)).sel === 0, "S highlights the first slot (Accept)");
    await P.keyboard.press("KeyE");
    check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "E commits the highlighted slot and the wheel closes");
    check(await questOn(P, "black_run"), "the quest is accepted");
    // E on a wheel with nothing highlighted leaves
    await P.keyboard.press("KeyE");
    await until(P, () => window.__levi.choice.info.open, null, 3000);
    await P.keyboard.press("KeyE");
    check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "E with nothing highlighted leaves");

    // ---- a long counter: the bar's wheel of groups, a purchase by key and the same again
    check(await toBar(P), "desktop: in a bar, at the counter");
    let bar = null;
    for (let k = 0; k < 8 && !bar; k++) {
      await P.keyboard.press("KeyE");
      bar = await until(
        P,
        () => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes("group:shot") && window.__levi.choice.info,
        null,
        1000,
      );
    }
    check(!!bar && bar.labels.length <= 10, `E opens the bar's wheel of groups: ${JSON.stringify(bar?.labels)}`);
    check(
      !!bar && /€\d+/.test(bar.subs[bar.ids.indexOf("group:shot")] ?? ""),
      `a group's slot says what it costs (${bar?.subs[bar?.ids.indexOf("group:shot")]})`,
    );
    await shot(P, "bar-groups");
    await P.keyboard.press(`Digit${bar.ids.indexOf("group:shot") + 1}`);
    const shots = await until(P, () => window.__levi.choice.info.group === "shot" && window.__levi.choice.info, null, 2000);
    const k = shots ? shots.ids.indexOf("kossu") : -1;
    check(k >= 0, `the number key opens Shots: ${JSON.stringify(shots?.labels)} ${JSON.stringify(shots?.subs)}`);
    await shot(P, "bar-shots");
    const price = Number(/€(\d+)/.exec(shots.subs[k])?.[1]);
    const m0 = await P.evaluate(() => window.__levi.state.stats.money);
    await P.keyboard.press(`Digit${k + 1}`);
    const m1 = await moneyAfter(P, m0);
    check(m1 === m0 - price, `a kossu by key: €${m0} → €${m1} (€${price} on the wheel)`);
    check((await info(P)).open && (await info(P)).group === "shot", "the wheel stays open in Shots after the purchase");
    await P.keyboard.press(`Digit${k + 1}`);
    const m2 = await moneyAfter(P, m1);
    check(m2 === m1 - price, `the same again: €${m1} → €${m2}`);
    await P.evaluate((p) => (window.__levi.state.stats.money = p - 1), price);
    check(!!(await until(P, (k) => window.__levi.choice.info.off[k], k, 2000)), "short of money: the kossu is greyed out");
    const m3 = await P.evaluate(() => window.__levi.state.stats.money);
    await P.keyboard.press(`Digit${k + 1}`);
    await sleep(500);
    check((await P.evaluate(() => window.__levi.state.stats.money)) === m3, "and choosing it buys nothing");
    // a line that has nothing to do with the wheel shows while it is open, clear of it; a standing tip waits for it to close
    await P.evaluate(() => {
      const ev = window.__levi.state.events;
      ev.push({ text: "Someone across the room shouts your name.", kind: "info" });
      ev.push({ text: "A standing tip that can wait.", kind: "info", after: true });
    });
    const shown = await until(
      P,
      () => {
        const t = [...document.querySelectorAll(".toasts .toast:not(.out)")].find((e) => /shouts your name/.test(e.textContent));
        const w = document.querySelector(".rwheel.choice")?.getBoundingClientRect();
        if (!t || !w) return null;
        const r = t.getBoundingClientRect();
        return { clear: r.top >= w.bottom || r.bottom <= w.top };
      },
      null,
      12000, // after the purchases' own lines
    );
    check(!!shown?.clear, `a line from elsewhere shows with the wheel open, clear of it (${JSON.stringify(shown)})`);
    await sleep(6000);
    check(
      (await P.evaluate(() => [...document.querySelectorAll(".toasts .toast")].every((e) => !/can wait/.test(e.textContent)))) && (await info(P)).open,
      "a standing tip waits while the wheel is open",
    );
    await P.keyboard.press("Escape");
    await P.keyboard.press("Escape");
    check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "Esc twice: back to the groups, then away from the counter");

    // ---- going back from Ask the way when there is nobody to go back to (indoors nobody is in front of you)
    await P.evaluate(() => {
      const p = window.__levi.state.player;
      window.__leviSocial.npc.pick("soc:way", { x: p.x + 1, z: p.z, role: "tourist" });
    });
    check(!!(await until(P, () => window.__levi.choice.openKey === "soc:way", null, 2000)), "Ask the way opens its wheel");
    await P.keyboard.press("Escape");
    check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "Esc from Ask the way with nobody in front of you closes the wheel");

    // ---- a venue without a walk-in interior (an old save): a bartending shift takes the counter's place and hands it back
    const barId = await P.evaluate(() => window.__levi.state.interior.id);
    await P.evaluate(() => window.__levi.interiors.exit());
    await until(P, () => !window.__levi.state.interior && window.__levi.state.player.mode !== "inside", null, 10000);
    await P.evaluate((id) => {
      const L = window.__levi;
      L.state.player.mode = "inside";
      L.state.player.venueId = id;
    }, barId);
    const counter = await until(P, () => window.__levi.choice.info.ids.includes("crime:shift") && window.__levi.choice.info, null, 3000);
    check(!!counter, `an old save inside a bar opens its counter: ${JSON.stringify(counter?.labels)}`);
    await P.keyboard.press(`Digit${(counter?.ids.indexOf("crime:shift") ?? 0) + 1}`);
    check(!!(await until(P, () => window.__levi.choice.openKey === "crime:shift", null, 2000)), "the bartending shift takes the counter's place");
    await P.keyboard.press("KeyE");
    check(
      !!(await until(P, () => window.__levi.choice.info.ids.includes("crime:shift") && window.__levi.state.player.mode === "inside", null, 3000)),
      "walking out of the shift hands back to the counter",
    );
    await P.keyboard.press("KeyE");
    check(
      !!(await until(P, () => window.__levi.state.player.mode !== "inside" && !window.__levi.choice.isOpen, null, 5000)),
      "E at the counter leaves the venue",
    );
    // lesser lines play one at a time at full length: the trip's opening tips are still ahead of it
    check(
      !!(await until(P, () => [...document.querySelectorAll(".toasts .toast")].some((e) => /can wait/.test(e.textContent)), null, 30000)),
      "the standing tip shows once the wheel closes",
    );
    checkNoErrors("choicewheel desktop", P);
    await ctx.close();
  }

  // ---------------------------------------------------------------- touch
  {
    const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
    const P = watchErrors(await ctx.newPage());
    await P.routeWebSocket(/.*/, (ws) => ws.close());
    await P.goto(`${BASE}/?debug&season=off&wx=calm`);
    await waitTitle(P);
    await startNew(P);
    check(await skipIntro(P, { synthetic: true }), "touch: intro skipped");
    const cdp = await ctx.newCDPSession(P);
    const tap = async (i) => {
      const p = await P.evaluate((i) => window.__levi.choice.slotPoint(i), i);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1 }] });
      await sleep(80);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await P.evaluate(() => (window.__levi.state.stats.hasSkis = true));
    await toGiver(P, "instructor");
    // the on-screen E button (a tap)
    const e = await P.evaluate(() => {
      const b = document.querySelector(".tc-e");
      if (!b || b.getBoundingClientRect().width === 0) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (e) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: e.x, y: e.y, radiusX: 8, radiusY: 8, force: 1 }] });
      await sleep(80);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else await P.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", bubbles: true })));
    const main = await until(
      P,
      () => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes("ask:black_run") && window.__levi.choice.info,
      null,
      4000,
    );
    check(!!main, `touch: the E button opens Pirjo's wheel (${e ? "button" : "key event"})`);
    // they hide on the next touch update, a frame or two after the wheel opens
    const hidden = await until(P, () => [...document.querySelectorAll(".tc-e, .tc-jump")].every((b) => b.getBoundingClientRect().width === 0), null, 2000);
    check(hidden, "touch: the touch buttons step aside");
    const i = main ? main.ids.indexOf("ask:black_run") : 0;
    await tap(i);
    const offer = await until(P, () => window.__levi.choice.info.ids.includes("take:black_run") && window.__levi.choice.info, null, 3000);
    check(!!offer, "touch: tapping the quest shows Accept / Not now");
    await shot(P, "quest-offer-touch");
    await tap(1); // Not now
    check(!!(await until(P, () => window.__levi.choice.info.ids.includes("ask:black_run"), null, 2000)), "touch: Not now goes back to her list");
    await tap(i);
    await until(P, () => window.__levi.choice.info.ids.includes("take:black_run"), null, 3000);
    await tap(-1); // the hub goes back
    check(!!(await until(P, () => window.__levi.choice.info.ids.includes("ask:black_run"), null, 2000)), "touch: tapping the hub goes back");
    await tap(i);
    await until(P, () => window.__levi.choice.info.ids.includes("take:black_run"), null, 3000);
    await tap(0); // Accept
    check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "touch: Accept closes the wheel");
    check(await questOn(P, "black_run"), "touch: the quest is accepted");

    // ---- the bar by touch: tap a group, tap a drink twice, tap the hub to go back, × to leave
    check(await toBar(P), "touch: in a bar, at the counter");
    let bar = null;
    for (let k = 0; k < 8 && !bar; k++) {
      await P.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", bubbles: true })));
      await P.evaluate(() => document.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyE", bubbles: true })));
      bar = await until(
        P,
        () => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes("group:shot") && window.__levi.choice.info,
        null,
        1000,
      );
    }
    check(!!bar, "touch: the bar's wheel of groups is open");
    await tap(bar.ids.indexOf("group:shot"));
    const shots = await until(P, () => window.__levi.choice.info.group === "shot" && window.__levi.choice.info, null, 2000);
    const k = shots ? shots.ids.indexOf("kossu") : -1;
    check(k >= 0, "touch: tapping Shots opens it");
    await shot(P, "bar-shots-touch");
    const price = Number(/€(\d+)/.exec(shots.subs[k])?.[1]);
    const m0 = await P.evaluate(() => window.__levi.state.stats.money);
    await tap(k);
    const m1 = await moneyAfter(P, m0);
    await tap(k);
    const m2 = await moneyAfter(P, m1 || m0);
    check(m1 === m0 - price && m2 === m1 - price, `touch: two kossus, one tap each (€${m0} → €${m1} → €${m2})`);
    await tap(-1);
    check(
      !!(await until(P, () => window.__levi.choice.info.open && window.__levi.choice.info.group === null, null, 2000)),
      "touch: the hub goes back to the groups",
    );
    const x = await P.evaluate(() => {
      const b = document.querySelector(".tc-x");
      const r = b?.getBoundingClientRect();
      return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    });
    check(!!x, "touch: the × is there while the wheel is open");
    if (x) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x.x, y: x.y, radiusX: 8, radiusY: 8, force: 1 }] });
      await sleep(80);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "touch: × leaves the counter");
    }

    // ---- a bartending shift: the next order stays readable while the tip for the last one shows
    let counter = null;
    for (let k = 0; k < 8 && !counter; k++) {
      await P.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", bubbles: true })));
      await P.evaluate(() => document.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyE", bubbles: true })));
      counter = await until(P, () => window.__levi.choice.info.ids.includes("crime:shift") && window.__levi.choice.info, null, 1000);
    }
    await tap(counter ? counter.ids.indexOf("crime:shift") : 0);
    check(!!(await until(P, () => window.__levi.choice.openKey === "crime:shift", null, 2000)), "touch: a bartending shift starts");
    const order = await P.evaluate(() => window.__levi.choice.info.labels.indexOf(window.__levi.crime.shift.order.n));
    const line0 = await prompt(P);
    await tap(order);
    const both = await until(
      P,
      (line0) => {
        const t = [...document.querySelectorAll(".toasts .toast:not(.out)")].find((e) => /tip/.test(e.textContent));
        const pr = document.querySelector(".hud-prompt");
        const w = document.querySelector(".rwheel.choice")?.getBoundingClientRect();
        if (!t || !pr || !w || pr.innerText === line0) return null;
        const a = t.getBoundingClientRect(),
          b = pr.getBoundingClientRect();
        const apart = (r, q) => r.bottom <= q.top || q.bottom <= r.top || r.right <= q.left || q.right <= r.left;
        return {
          tip: t.textContent,
          order: pr.innerText,
          seen: getComputedStyle(pr).visibility === "visible" && getComputedStyle(t).visibility === "visible" && b.height > 0,
          clear: apart(a, b) && apart(a, w) && apart(b, w),
        };
      },
      line0,
      12000, // behind the kossus' own lines
    );
    check(!!both?.seen && both.clear, `touch: the next order and the tip both show, apart and off the wheel (${JSON.stringify(both)})`);
    await shot(P, "shift-tip-touch");
    if (x) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x.x, y: x.y, radiusX: 8, radiusY: 8, force: 1 }] });
      await sleep(80);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      check(!!(await until(P, () => !window.__levi.choice.info.open && !window.__levi.crime.shift, null, 2000)), "touch: × walks out of the shift");
    }
    checkNoErrors("choicewheel touch", P);
    await ctx.close();
  }
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
