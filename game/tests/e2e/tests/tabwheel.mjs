// The tabbed wheel: Gear and Emotes as two tabs of one wheel, similar gear stacked in one slot.
import { chromium, devices } from "playwright";
import {
  BASE,
  GPU_ARGS,
  check,
  exception,
  finish,
  until,
  watchErrors,
  checkNoErrors,
  boot,
  simWait,
  sleep,
  startNew,
  untilSim,
  waitTitle,
  skipIntro,
} from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const P = watchErrors(await ctx.newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(P, { query: "&lowgfx=1" });
  // a locked pointer sends every click to the canvas; these checks click the wheel itself
  // letting the lock go on its own opens the game menu, which takes the keyboard: close it again
  const freeMouse = async () => {
    await P.evaluate(() => document.exitPointerLock?.());
    await until(P, () => !document.pointerLockElement, null, 3000);
    // the menu opens 150 ms after the lock ends (gameMenu.feature.ts): close it only once it has had its chance, or it opens
    // after the close and keeps the keyboard for the rest of the run (#756)
    await sleep(500);
    await P.evaluate(() => window.__levi.gameMenu?.close());
  };
  await freeMouse();
  await P.evaluate(() => window.__levi.commands.push({ type: "carry", cmd: { a: "drop", put: true } }));
  check(!!(await until(P, () => !!window.__levi.state.carry)), "hands state ready");

  const info = () => P.evaluate(() => window.__levi.wheels.info);
  const isOpen = () => P.evaluate(() => window.__levi.wheels.isOpen);
  const focus = async () => (await info()).focus;
  const park = () => P.mouse.move(1270, 12);
  const tap = (code) => P.keyboard.press(code);
  const til = (fn, arg) => until(P, fn, arg, 3000).then((v) => !!v);
  const focusIs = (f) => til((f) => window.__levi.wheels.info.focus === f && window.__levi.wheels.isOpen, f);
  const close = async () => {
    if (await isOpen()) await P.keyboard.press("Escape");
    check(!!(await until(P, () => !window.__levi.wheels.isOpen, null, 3000)), "Escape closes the wheel");
  };
  const tapOpen = async (code) => {
    await tap(code);
    return !!(await until(P, () => window.__levi.wheels.info.open === "tabs", null, 3000));
  };
  const centre = (sel) =>
    P.evaluate((s) => {
      const e = document.querySelector(s);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel);
  const slotXY = (i) => P.evaluate((i) => window.__levi.wheels.oneSlotPoint(i), i);

  await park();
  check(!!(await until(P, () => window.__levi.wheels.canEmoteNow())), "emotes possible (both tabs can open)");
  check(await tapOpen("KeyI"), "a tap of I opens the wheel and it stays open");
  let w = await info();
  check(w.focus === "gear" && w.sel === -1, "I opens on Gear, nothing highlighted");
  check(/RMB \/ Q: tab/.test(await P.evaluate(() => document.querySelector(".rwheel.one.tabbed")?.textContent ?? "")), "the hub says how to switch tabs");
  await tap("KeyI");
  check(await focusIs("emotes"), "a second tap of I switches to Emotes");
  await tap("KeyI");
  check(await focusIs("gear"), "and again back to Gear");
  await tap("KeyY");
  check(await focusIs("emotes"), "Y shows Emotes");
  await tap("KeyI");
  check(await focusIs("gear"), "I shows Gear");
  await tap("Tab");
  check(await focusIs("emotes"), "Tab switches the tab");
  await tap("KeyQ");
  check(await focusIs("gear"), "Q switches the tab");
  await tap("KeyQ");
  check(await focusIs("emotes"), "Q again switches back");
  await P.mouse.click(1270, 12, { button: "right" });
  check(await focusIs("gear"), "a right click switches the tab and leaves the wheel open");
  const hub = await slotXY(-1);
  await P.mouse.click(hub.x, hub.y, { button: "right" });
  check(await focusIs("emotes"), "a right click on the middle switches too, and does not close");
  // clicks need a free cursor: while the pointer is locked the mouse only steers the wheel
  await freeMouse();
  const gearTab = await centre(".rwheel.one.tabbed .tabbar b[data-tab=gear]");
  await P.mouse.click(gearTab.x, gearTab.y);
  check(await focusIs("gear"), "a click on the Gear tab shows Gear");
  await P.mouse.move(hub.x - 30, hub.y + 30);
  await P.mouse.down();
  await P.mouse.move(hub.x + 10, hub.y + 32, { steps: 3 });
  await P.mouse.move(hub.x + 40, hub.y + 34, { steps: 3 });
  await P.mouse.up();
  check(await focusIs("emotes"), "a sideways drag across the middle switches the tab instead of closing");
  await park();
  await close();
  check((await tapOpen("Tab")) && (await focus()) === "emotes", "plain Tab opens on the tab used last (Emotes)");
  await close();
  check((await tapOpen("KeyI")) && (await focus()) === "gear", "I opens on Gear whatever was used last");
  await close();
  check((await tapOpen("Tab")) && (await focus()) === "gear", "plain Tab now opens on Gear");
  await close();
  check((await tapOpen("KeyY")) && (await focus()) === "emotes", "Y opens on Emotes");
  await close();
  await P.keyboard.down("KeyI");
  check(!!(await until(P, () => window.__levi.wheels.isOpen, null, 3000)), "hold I opens the wheel");
  await sleep(450);
  await P.keyboard.up("KeyI");
  check(await til(() => !window.__levi.wheels.isOpen), "letting go of a held I with nothing highlighted closes it");

  const me = () => P.evaluate(() => [window.__levi.state.player.x, window.__levi.state.player.z, window.__levi.state.player.y]);
  const here = await me();
  await P.keyboard.down("KeyY");
  check(await focusIs("emotes"), "hold Y opens on Emotes");
  for (const k of ["ArrowUp", "KeyW", "ArrowUp"]) await tap(k);
  await tap("Space");
  const jumped = await untilSim(P, (y) => window.__levi.state.player.y > y + 0.2 || !window.__levi.state.player.grounded, here[2], 0.8);
  const there = await me();
  check(!jumped && (await isOpen()), "Space with the wheel open is no jump");
  check(Math.hypot(there[0] - here[0], there[1] - here[1]) < 0.05, "the player stays put while the keys drive the wheel");
  const held = await info();
  check(held.sel >= 0 && !held.off[held.sel], `the arrows highlight an emote (${held.labels[held.sel]})`);
  await P.keyboard.up("KeyY");
  check(await til(() => !window.__levi.wheels.isOpen && window.__levi.wheels.emote !== 0), "letting go of Y plays the highlighted emote");
  await P.keyboard.down("ArrowUp");
  const walked = await untilSim(P, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) > 0.5, there, 5);
  await P.keyboard.up("ArrowUp");
  check(!!walked, "Up walks again once the wheel is closed");

  await untilSim(P, () => window.__levi.state.player.speed < 0.2, null, 5);
  check(await tapOpen("KeyI"), "a tap of I standing still leaves the wheel open");
  await simWait(P, 0.6);
  check(await isOpen(), "it stays open while the player stands still");
  await P.evaluate(() => {
    window.__push = setInterval(() => {
      const p = window.__levi.state.player;
      p.vx = 4;
      p.vz = 0;
      p.speed = 4;
    }, 5);
  });
  const shut = await untilSim(P, () => !window.__levi.wheels.isOpen, null, 3);
  await P.evaluate(() => clearInterval(window.__push));
  check(!!shut, "the open wheel closes once the player is moved");
  await untilSim(P, () => window.__levi.state.player.speed < 0.2, null, 5);
  const still = await me();
  await P.keyboard.down("ArrowUp");
  const again = await untilSim(P, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) > 0.5, still, 5);
  await P.keyboard.up("ArrowUp");
  check(!!again, "and the movement keys work again");

  await P.evaluate(() => {
    window.__levi.state.stats.hasSkis = true;
    window.__levi.commands.push({ type: "toggleSkis" });
  });
  check(!!(await untilSim(P, () => window.__levi.state.player.mode === "ski", null, 5)), "skis on");
  await tap("KeyY");
  await simWait(P, 0.2);
  check(!(await isOpen()), "on skis Y opens nothing");
  await P.keyboard.down("KeyI");
  check(await til(() => window.__levi.wheels.isOpen), "on skis I opens the wheel");
  await P.keyboard.up("KeyI");
  check(await til(() => !window.__levi.wheels.isOpen), "on skis a quick tap of I closes it on release");
  await P.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
  check(!!(await untilSim(P, () => window.__levi.state.player.mode === "walk", null, 5)), "skis off");

  await P.evaluate(() => {
    for (const id of ["thermos", "headlamp"]) window.__levi.commands.push({ type: "loot", cmd: { a: "pocket", id } });
    window.__levi.commands.push({ type: "crime", cmd: { a: "take", w: "shovel" } });
  });
  check(!!(await until(P, () => !!window.__levi.state.crime && window.__levi.state.loot?.pocket.length === 2, null, 5000)), "two things in the pockets");
  const kit = () =>
    P.evaluate(() => {
      const s = window.__levi.state;
      s.crime.weapon = null;
      s.crime.guns = { rifle: 8, flaregun: 2 };
      s.stats.hasSkis = true;
      s.carry.hand = { item: "beer", sips: 3, total: 4 };
      s.carry.cigs = 5;
      s.carry.smoke = null;
      s.skirob = { carried: { itemId: 1, label: "race skis", kind: "race" } };
    });
  await kit();
  await simWait(P, 0.2);

  check(await tapOpen("KeyI"), "the wheel opens with a full kit");
  w = await info();
  const fams = w.stacks.map((s) => s.fam).join();
  check(fams === "drink,smoke,weapon,free,phone,slide,skis,pockets", `eight Gear slots in family order (${fams})`);
  check(w.keys.slice(0, 8).join("") === "12345678", "keys 1–8 on the eight slots");
  const weapon = w.stacks[2];
  check(
    weapon.of >= 2 && weapon.labels.some((l) => /rifle/i.test(l)) && weapon.labels.some((l) => /flare/i.test(l)),
    `both guns in the weapon stack (${weapon.labels.join(" · ")})`,
  );
  check(
    w.stacks[6].labels.some((l) => /stolen skis/i.test(l)),
    `the stolen pair in the Skis stack (${w.stacks[6].labels.join(" · ")})`,
  );
  check(
    w.stacks[7].labels.some((l) => /headlamp/i.test(l)),
    `the headlamp in Pockets (${w.stacks[7].labels.join(" · ")})`,
  );
  check(
    w.stacks[0].labels.some((l) => /thermos/i.test(l)),
    "the thermos in Food & drink",
  );

  const usable = w.off.map((o, i) => (o ? -1 : i)).filter((i) => i >= 0);
  const seen = new Set();
  for (let k = 0; k <= w.labels.length; k++) {
    await tap("ArrowRight");
    seen.add((await info()).sel);
  }
  check(usable.every((i) => seen.has(i)) && [...seen].every((i) => usable.includes(i)), `→ visits every usable Gear slot (${[...seen].join(",")})`);
  for (let i = 0; i < 8; i++) {
    const st = w.stacks[i];
    if (st.of < 2) continue;
    await tap(`Digit${i + 1}`);
    check((await info()).sel === i && (await isOpen()), `${i + 1} highlights the ${st.fam} stack and does not use it`);
    const shown = new Set();
    for (let k = 0; k < st.of; k++) {
      shown.add((await info()).labels[i]);
      await tap(`Digit${i + 1}`);
    }
    check(
      st.labels.every((l) => shown.has(l)),
      `${i + 1} again reaches every thing in the ${st.fam} stack (${[...shown].join(" · ")})`,
    );
  }
  await tap("Digit3");
  const at0 = (await info()).stacks[2].at;
  await tap("ArrowDown");
  const at1 = (await info()).stacks[2].at;
  await tap("ArrowUp");
  check(at1 === (at0 + 1) % weapon.of && (await info()).stacks[2].at === at0, "↓ shows the next thing in the stack, ↑ the one before");
  await P.mouse.wheel(0, 120);
  const stepped = await til((a) => window.__levi.wheels.info.stacks[2].at !== a, at0);
  await P.mouse.wheel(0, -120);
  check(
    stepped && (await til((a) => window.__levi.wheels.info.stacks[2].at === a, at0)) && (await isOpen()),
    "the mouse wheel steps through the highlighted stack",
  );
  const next = await centre('.rwheel.one.tabbed .slot[data-i="2"] .mk .cy[data-d="1"]');
  check(!!next, "the weapon stack shows ‹ ›");
  if (next) {
    await P.mouse.click(next.x, next.y);
    check(
      (await til((a) => window.__levi.wheels.info.stacks[2].at === a, (at0 + 1) % weapon.of)) && (await isOpen()),
      "a click on › shows the next thing and uses nothing",
    );
  }
  await park();

  const s5 = await slotXY(4);
  await P.mouse.move(s5.x, s5.y);
  check(await til(() => window.__levi.wheels.info.sel === 4), "the free cursor highlights the slot under it");
  await tap("KeyE");
  await simWait(P, 0.2);
  check((await isOpen()) && !(await P.evaluate(() => window.__levi.phone.isOpen)), "E leaves a highlight made by the mouse alone");
  await tap("Digit1");
  check((await info()).sel === 0, "1 takes the highlight from the cursor");
  await P.mouse.move(s5.x + 2, s5.y + 2);
  await simWait(P, 0.2);
  check((await info()).sel === 0, "a cursor resting on another slot does not take the key highlight away");
  for (let k = 0; k < w.stacks[0].of && !/^Sip/.test((await info()).labels[0]); k++) await tap("Digit1");
  check(/^Sip/.test((await info()).labels[0]), "the drink stack shows the beer");
  const sips = await P.evaluate(() => window.__levi.state.carry.hand?.sips);
  await tap("KeyE");
  check(!(await isOpen()), "E uses a highlight made with keys");
  check(!!(await until(P, (n) => (window.__levi.state.carry.hand?.sips ?? 0) < n, sips, 3000)), "a sip taken");
  await park();

  await untilSim(P, () => !(window.__levi.state.carry.sipT > 0), null, 5);
  check(await tapOpen("KeyI"), "the wheel opens again");
  const s1 = await slotXY(0);
  const s5b = await slotXY(4);
  await P.mouse.move(s1.x, s1.y);
  await P.mouse.down();
  await P.mouse.move((s1.x + s5b.x) / 2, (s1.y + s5b.y) / 2, { steps: 4 });
  await P.mouse.move(s5b.x, s5b.y, { steps: 4 });
  await P.mouse.up();
  check(await til(() => window.__levi.phone.isOpen && !window.__levi.wheels.isOpen), "a drag from a stack onto the phone slot opens the phone");
  await P.keyboard.press("Escape");
  check(await til(() => !window.__levi.phone.isOpen), "the phone closes");
  await park();

  check(await tapOpen("KeyY"), "Y opens on Emotes");
  w = await info();
  const eUsable = w.off.map((o, i) => (o ? -1 : i)).filter((i) => i >= 0);
  const eSeen = new Set();
  for (let k = 0; k <= w.labels.length; k++) {
    await tap("ArrowRight");
    eSeen.add((await info()).sel);
  }
  check(eUsable.length > 5 && eUsable.every((i) => eSeen.has(i)), `→ visits every emote (${w.labels.length}: ${w.labels.join(" · ")})`);
  await close();

  await P.evaluate(() => {
    window.__levi.state.carry.hand = null;
  });
  await tapOpen("KeyI");
  await tap("Digit3");
  for (let k = 0; k < weapon.of && !/flare/i.test((await info()).labels[2]); k++) await tap("Digit3");
  check(/^Draw the flare/i.test((await info()).labels[2]), "3 again reaches the flare gun");
  await tap("Enter");
  check(!!(await until(P, () => window.__levi.state.crime.weapon?.id === "flaregun", null, 3000)), "Enter draws the flare gun (hands empty)");
  check(await tapOpen("KeyI"), "the wheel opens again");
  check(/flare/i.test((await info()).labels[2]), `slot 3 shows the flare gun at the next opening (${(await info()).labels[2]})`);
  await close();

  await P.evaluate(() => {
    window.__levi.state.crime.weapon = { id: "shovel", dur: 20 };
  });
  await tapOpen("KeyI");
  w = await info();
  check(
    w.stacks[2].labels.some((l) => /shovel/i.test(l)) && w.stacks[2].labels.some((l) => /rifle/i.test(l)) && w.stacks[2].labels.some((l) => /flare/i.test(l)),
    `the shovel in hand and both guns share the weapon stack (${w.stacks[2].labels.join(" · ")})`,
  );
  await tap("Digit3");
  for (let k = 0; k < w.stacks[2].of && !/rifle/i.test((await info()).labels[2]); k++) await tap("Digit3");
  await tap("Enter");
  check(!!(await until(P, () => window.__levi.state.crime.weapon?.id === "rifle", null, 3000)), "drawing the rifle from there swaps the shovel for it");
  await park();

  await kit();
  await simWait(P, 0.2);
  await tapOpen("KeyI");
  const shows = (await info()).labels.slice(0, 8);
  await close();
  const runs = await P.evaluate(() => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => window.__levi.wheels.one.hotkeyEntry(n)?.label ?? ""));
  check(shows.join() === runs.join(), `1–8 with the wheel closed are what the slots show (${shows.join(" · ")})`);
  const sip0 = await P.evaluate(() => window.__levi.state.carry.hand?.sips ?? 0);
  const sipFree = () => untilSim(P, () => !(window.__levi.state.carry.sipT > 0), null, 5);
  await sipFree();
  if (/^Sip/.test(shows[0])) {
    await tap("Digit1");
    check(!!(await until(P, (n) => (window.__levi.state.carry.hand?.sips ?? 0) < n, sip0, 3000)), "1: a sip");
  }
  await sipFree();
  if (/Light up/.test(shows[1])) {
    const lit0 = await P.evaluate(() => window.__levi.state.carry.lightSeq);
    await tap("Digit2");
    check(!!(await until(P, (n) => window.__levi.state.carry.lightSeq > n, lit0, 3000)), "2: tries to light up");
  }
  await P.evaluate(() => {
    const c = window.__levi.state.carry;
    c.hand = null;
    c.smoke = null;
  });
  await simWait(P, 0.2);
  const three = await P.evaluate(() => window.__levi.wheels.one.hotkeyEntry(3)?.label ?? "");
  await tap("Digit3");
  check(
    /^Draw/.test(three) && !!(await until(P, () => /rifle|flaregun/.test(window.__levi.state.crime.weapon?.id ?? ""), null, 3000)),
    `3 with empty hands draws a gun (${three})`,
  );
  await tap("Digit4");
  check(!!(await until(P, () => !window.__levi.state.crime.weapon, null, 3000)), "4: hands free puts the gun away");
  await tap("Digit5");
  check(!!(await until(P, () => window.__levi.phone.isOpen, null, 3000)), "5: the phone");
  await P.keyboard.press("Escape");
  check(!!(await until(P, () => !window.__levi.phone.isOpen, null, 3000)), "the phone closes");
  const eight = await P.evaluate(() => window.__levi.wheels.one.hotkeyEntry(8)?.label ?? "");
  const lamp0 = await P.evaluate(() => !!window.__levi.state.loot?.lamp);
  if (/headlamp/i.test(eight)) {
    await tap("Digit8");
    check(!!(await until(P, (l) => !!window.__levi.state.loot?.lamp !== l, lamp0, 3000)), `8: Pockets uses what it shows (${eight})`);
  } else check(false, `8 shows the headlamp after it was the last used from Pockets? (${eight})`);
  const seven = await P.evaluate(() => window.__levi.wheels.one.hotkeyEntry(7)?.label ?? "");
  if (/^Skis on/.test(seven)) {
    await tap("Digit7");
    check(!!(await until(P, () => window.__levi.state.player.mode === "ski", null, 5000)), "7: skis on");
    await P.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
    await until(P, () => window.__levi.state.player.mode === "walk", null, 5000);
  } else console.log(`(7 shows "${seven}": its effect is not checked)`);
  checkNoErrors("tabwheel desktop", P);
  await ctx.close();

  const pc = await browser.newContext({ ...devices["iPhone 13 landscape"] });
  const T = watchErrors(await pc.newPage());
  await T.routeWebSocket(/.*/, (ws) => ws.close());
  await T.goto(`${BASE}/?debug&lowgfx=1&season=off&wx=calm`);
  await waitTitle(T);
  await startNew(T);
  check(await skipIntro(T, { synthetic: true }), "phone: in the game");
  await T.evaluate(() => window.__levi.commands.push({ type: "carry", cmd: { a: "drop", put: true } }));
  await until(T, () => !!window.__levi.state.carry);
  await T.evaluate(() => window.__levi.commands.push({ type: "crime", cmd: { a: "take", w: "shovel" } }));
  await until(T, () => !!window.__levi.state.crime, null, 5000);
  await T.evaluate(() => {
    const s = window.__levi.state;
    s.crime.weapon = null;
    s.crime.guns = { rifle: 8, flaregun: 2 };
    s.stats.hasSkis = true;
    s.carry.hand = { item: "beer", sips: 3, total: 4 };
    s.carry.cigs = 5;
  });
  check(
    !!(await until(T, () => window.__levi.wheels.canEmoteNow() && (document.querySelector(".tc-h")?.getBoundingClientRect().width ?? 0) > 0, null, 15000)),
    "phone: on foot, the HANDS button shown",
  );
  const tinfo = () => T.evaluate(() => window.__levi.wheels.info);
  const cdp = await pc.newCDPSession(T);
  const touch = (type, pts) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 })) });
  // waits for the element to be laid out: right after a state change it may not exist yet, and a null point would throw in touch()
  const tcentre = async (sel) => {
    const pt = await until(
      T,
      (s) => {
        const e = [...document.querySelectorAll(s)].find((q) => q.getBoundingClientRect().width > 0);
        if (!e) return null;
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      sel,
      3000,
    );
    return pt || null;
  };
  const ttap = async (pt) => {
    await touch("touchStart", [pt]);
    await touch("touchEnd", []);
  };
  const swipe = async (pt, dx, dy = 3) => {
    await touch("touchStart", [pt]);
    await touch("touchMove", [{ x: pt.x + dx / 2, y: pt.y + dy / 2 }]);
    await touch("touchMove", [{ x: pt.x + dx, y: pt.y + dy }]);
    await touch("touchEnd", []);
  };
  const ttil = (fn, arg) => until(T, fn, arg, 3000).then((v) => !!v);
  const tfocus = (f) => ttil((f) => window.__levi.wheels.info.focus === f && window.__levi.wheels.isOpen, f);
  const tat = (a) => ttil((a) => window.__levi.wheels.info.stacks[2]?.at === a && window.__levi.wheels.isOpen, a);
  // the items button opens the wheel with a tap; a drag off HANDS (before the hold starts a throw) opens it too
  await ttap(await tcentre(".tc-items"));
  check(await tfocus("gear"), "phone: a tap on the items button opens the wheel on Gear");
  await T.keyboard.press("Escape");
  check(await ttil(() => !window.__levi.wheels.isOpen), "phone: Escape closes it");
  const hands = await tcentre(".tc-h");
  // sent together: a slow frame between them would run out the 150 ms drag window and turn the press into a hold
  await Promise.all([touch("touchStart", [hands]), touch("touchMove", [{ x: hands.x, y: hands.y - 30 }])]);
  const thub = await until(T, () => window.__levi.wheels.oneSlotPoint(-1), null, 5000);
  check(!!thub, "phone: dragging off HANDS opens the wheel");
  await touch("touchMove", [thub]);
  await touch("touchEnd", []);
  check(await tfocus("gear"), "phone: it stays open on Gear");
  await ttap(await tcentre(".rwheel.one.tabbed .tabbar b[data-tab=emotes]"));
  check(await tfocus("emotes"), "phone: a tap on Emotes shows the emotes");
  await ttap(await tcentre(".rwheel.one.tabbed .tabbar b[data-tab=gear]"));
  check(await tfocus("gear"), "phone: a tap on Gear shows the gear");
  await swipe({ x: thub.x - 40, y: thub.y + 20 }, 80);
  check(await tfocus("emotes"), "phone: a swipe across the middle switches the tab and does not close");
  await swipe({ x: thub.x + 40, y: thub.y + 20 }, -80);
  check(await tfocus("gear"), "phone: and back");
  await T.evaluate(() => {
    window.__levi.state.carry.hand = null;
  });
  const wst = (await tinfo()).stacks[2];
  check(wst.of >= 2, `phone: the weapon stack holds both guns (${wst.labels.join(" · ")})`);
  const nextAt = (wst.at + 1) % wst.of;
  await ttap(await tcentre('.rwheel.one.tabbed .slot[data-i="2"] .mk .cy[data-d="1"]'));
  check(await tat(nextAt), "phone: › shows the next gun and uses nothing");
  await ttap(await tcentre('.rwheel.one.tabbed .slot[data-i="2"] .mk .cy[data-d="-1"]'));
  check(await tat(wst.at), "phone: ‹ goes back");
  const s3 = await T.evaluate(() => window.__levi.wheels.oneSlotPoint(2));
  await swipe({ x: s3.x - 20, y: s3.y }, 50);
  check(await tat(nextAt), "phone: a swipe across the stack shows the next gun and uses nothing");
  await swipe({ x: s3.x - 10, y: s3.y - 14 }, 22, 20);
  await simWait(T, 0.3);
  const dragged = await tinfo();
  check(
    dragged.open === "tabs" && dragged.stacks[2]?.at === nextAt,
    `phone: a slanted drag on a stack leaves it as it was and the wheel open (open ${dragged.open}, at ${dragged.stacks[2]?.at} of ${nextAt})`,
  );
  check(!(await T.evaluate(() => window.__levi.state.crime.weapon)), "phone: nothing drawn by cycling or dragging");
  const geo = await T.evaluate(() => {
    const el = document.querySelector(".rwheel.one.tabbed");
    const box = (e) => {
      const r = e?.getBoundingClientRect();
      return r && r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
    };
    const slots = [...el.querySelectorAll(".slot")].map(box);
    const hit = (b) => !!b && slots.some((r) => r.l < b.r && r.r > b.l && r.t < b.b && r.b > b.t);
    const reach = (e, sel) => {
      const r = e.getBoundingClientRect();
      const x = r.left + r.width / 2,
        y = r.top + r.height / 2;
      const h = 21.5;
      return [
        [x - h, y - h],
        [x + h, y - h],
        [x - h, y + h],
        [x + h, y + h],
      ].every(([px, py]) => document.elementFromPoint(px, py)?.closest(sel) === e);
    };
    const tabs = [...el.querySelectorAll(".tabbar b")];
    const arrows = [...el.querySelectorAll(".mk .cy")];
    const out = slots.filter((r) => r.l < 0 || r.t < 0 || r.r > innerWidth || r.b > innerHeight).length;
    return {
      tabs: tabs.map((b) => `${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`),
      tabsOk: tabs.length === 2 && tabs.every((b) => b.getBoundingClientRect().height >= 44 && b.getBoundingClientRect().width >= 44),
      arrowsOk: arrows.length >= 2 && arrows.every((a) => reach(a, ".mk .cy")),
      arrowsBad:
        arrows
          .filter((a) => !reach(a, ".mk .cy"))
          .map((a) => {
            const r = a.getBoundingClientRect();
            const at = (dx, dy) => document.elementFromPoint(r.left + r.width / 2 + dx, r.top + r.height / 2 + dy);
            const name = (e) => (e === a ? "it" : (e?.className?.baseVal ?? e?.className ?? "none"));
            return `slot ${a.closest(".slot")?.dataset.i}${a.dataset.d} ${Math.round(r.width)}x${Math.round(r.height)}: ${[at(-21.5, -21.5), at(21.5, -21.5), at(-21.5, 21.5), at(21.5, 21.5)].map(name).join("/")}`;
          })
          .join("; ") || "none",
      xHit: hit(box(document.querySelector(".tc-x"))),
      moneyHit: hit(box(document.querySelector(".hud-tr"))),
      tabHit: tabs.some((b) => hit(box(b))),
      out,
    };
  });
  check(geo.tabsOk, `phone: both tabs at least 44 px (${geo.tabs.join(", ")})`);
  check(geo.arrowsOk, `phone: every ‹ › reachable over a 44 px square (failing: ${geo.arrowsBad})`);
  check(!geo.xHit && !geo.moneyHit, "phone: no slot under the × or the money plate");
  check(!geo.tabHit, "phone: no slot under the tabs");
  check(geo.out === 0, `phone: every slot on the screen (${geo.out} off it)`);
  await ttap(await tcentre(".tc-x"));
  check((await tinfo()).open === null, "phone: × closes the wheel");
  checkNoErrors("tabwheel phone", T);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
