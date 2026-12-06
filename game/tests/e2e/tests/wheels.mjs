// The emote and equipment wheels from the keyboard, one player, offline, with real key presses:
//   - hold I with a full set of equipment (9 slots): Right / Left step round the ring one slot per press, visit every
//     usable slot, skip the greyed ones, wrap; Down / Up do the same; the player does not move while the wheel is open
//   - the phone (the 5th slot, which the old arrow-points-at-an-angle wheel could not reach) picked with arrows + Enter
//   - two things in the pockets (11 entries, a ring of groups): arrows reach every group, Enter opens one, arrows
//     reach every entry in it, Esc goes back; the thermos picked from "Food & drink" with arrows + Enter only
//   - the emote wheel (Y): arrows visit every emote
//   - swapping in place: Y in the equipment wheel opens the emotes, I in the emotes the equipment, Tab either way;
//     nothing highlighted after a swap, letting go of the first key picks nothing, letting go of the key that swapped
//     picks; Space in a swapped wheel is no jump; on skis (no emotes) Y leaves the equipment wheel as it is
//   - E picks only a highlight made with the arrows: a mouse-made one is left alone (Enter still picks it)
//   - after closing, the arrows walk again
// With ONEWHEEL_ENABLED on, Y and I open the tabbed wheel instead (tabwheel.mjs) and this test skips.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, watchErrors, checkNoErrors, boot, skip } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const P = watchErrors(await ctx.newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(P, { query: "&lowgfx=1" });
  if ((await P.evaluate(() => window.__levi.wheels.variant)) === "tabs")
    await skip(browser, "ONEWHEEL_ENABLED is on: Y and I open the tabbed wheel (tabwheel.mjs)");
  await P.evaluate(() => window.__levi.commands.push({ type: "carry", cmd: { a: "drop", put: true } }));
  check(!!(await until(P, () => !!window.__levi.state.carry)), "hands state ready");
  // a full set: a beer in hand, a pack of smokes, own skis, walking on snow
  const kit = () =>
    P.evaluate(() => {
      const s = window.__levi.state;
      s.stats.hasSkis = true;
      s.carry.hand = { item: "beer", sips: 3, total: 4 };
      s.carry.cigs = 5;
    });
  await kit();
  const info = () => P.evaluate(() => window.__levi.wheels.info);
  const pos = () => P.evaluate(() => [window.__levi.state.player.x, window.__levi.state.player.z]);
  const press = async (code) => {
    await P.keyboard.press(code);
    return (await info()).sel;
  };
  /** press `code` once per slot and one more: the slots visited in order */
  const walk = async (code) => {
    const n = (await info()).labels.length;
    const seen = [];
    for (let k = 0; k <= n; k++) seen.push(await press(code));
    return seen;
  };
  /** press `code` until slot i is highlighted, at most once round the ring */
  const stepTo = async (i, code) => {
    const n = (await info()).labels.length;
    for (let k = 0; k <= n && (await info()).sel !== i; k++) await press(code);
    if ((await info()).sel !== i) throw new Error(`${code} never reached slot ${i}`);
  };
  const usable = (w) => w.labels.map((_, i) => i).filter((i) => !w.off[i]);
  const covers = (seen, w) => {
    const want = usable(w);
    return want.every((i) => seen.includes(i)) && seen.every((i) => i >= 0 && !w.off[i]);
  };

  // ---- the equipment wheel, flat: nine slots
  const at0 = await pos();
  await P.keyboard.down("KeyI");
  const eq = await until(P, () => window.__levi.wheels.info.open === "equip");
  check(!!eq, "hold I opens the equipment wheel");
  const flat = await info();
  check(flat.labels.length === 9 && flat.group === null, `a flat ring of nine (${flat.labels.join(" · ")})`);
  check(flat.off.some(Boolean), "some slots are greyed (no weapon, nowhere to put the skis)");
  const right = await walk("ArrowRight");
  check(covers(right, flat), `Right visits every usable slot, never a greyed one (${right.join(",")})`);
  check(right[0] === usable(flat)[0], "Right from nothing starts at the top");
  const step = usable(flat);
  check(
    right.every((i, k) => k === 0 || i === step[(step.indexOf(right[k - 1]) + 1) % step.length]),
    "one usable slot clockwise per press, wrapping",
  );
  const left = await walk("ArrowLeft");
  check(covers(left, flat), `Left visits every usable slot the other way (${left.join(",")})`);
  check(left[1] === step[(step.indexOf(left[0]) - 1 + step.length) % step.length], "Left steps anticlockwise");
  check(covers(await walk("ArrowDown"), flat) && covers(await walk("ArrowUp"), flat), "Down and Up step round the ring too");
  const at1 = await pos();
  check(Math.hypot(at1[0] - at0[0], at1[1] - at0[1]) < 0.05, "the player stays put while the arrows drive the wheel");
  // the phone: slot 5, at an angle no arrow pointed at before
  const phone = flat.labels.indexOf("Phone");
  await stepTo(phone, "ArrowRight");
  await P.keyboard.press("Enter");
  check(!!(await until(P, () => window.__levi.phone.isOpen)), "arrows to Phone + Enter opens the phone");
  await P.keyboard.up("KeyI");
  check((await info()).open === null, "the wheel is closed");
  await P.keyboard.press("Escape");
  check(!!(await until(P, () => !window.__levi.phone.isOpen)), "Esc closes the phone");

  // ---- the equipment wheel with two things in the pockets: eleven entries, a ring of groups
  await P.evaluate(() => {
    for (const id of ["thermos", "firecrackers"]) window.__levi.commands.push({ type: "loot", cmd: { a: "pocket", id } });
  });
  check(!!(await until(P, () => window.__levi.state.loot?.pocket.length === 2)), "two things in the pockets");
  await kit();
  await P.keyboard.down("KeyI");
  await until(P, () => window.__levi.wheels.info.open === "equip");
  const top = await info();
  check(top.labels.length < 11 && top.labels.includes("Food & drink"), `grouped: ${top.labels.join(" · ")}`);
  const topSeen = await walk("ArrowRight");
  check(covers(topSeen, top), `Right visits every group and lone entry (${topSeen.join(",")})`);
  const GROUPS = ["Food & drink", "Weapons", "Hands & phone", "Skis & sleds", "Pockets"];
  const entries = new Set();
  for (const g of usable(top)) {
    // a lone entry on the top ring is reached already; Enter would use it
    if (!GROUPS.includes(top.labels[g])) {
      entries.add(top.labels[g]);
      continue;
    }
    await stepTo(g, "ArrowRight");
    await P.keyboard.press("Enter");
    const w = await info();
    check(!!w.group, `Enter opens "${top.labels[g]}"`);
    const seen = await walk("ArrowRight");
    check(covers(seen, w), `inside "${top.labels[g]}": Right visits every usable entry (${w.labels.join(" · ")})`);
    for (const i of seen) entries.add(w.labels[i]);
    await P.keyboard.press("Escape");
    check((await info()).group === null && (await info()).open === "equip", `Esc from "${top.labels[g]}" back to the groups`);
  }
  check(
    ["Thermos", "Light a firecracker", "Sip beer", "Light up", "Phone", "Hands free", "Skis on"].every((l) => entries.has(l)),
    `every usable entry reached (${[...entries].join(" · ")})`,
  );
  // the thermos, with arrows and Enter only
  const food = (await info()).labels.indexOf("Food & drink");
  await stepTo(food, "ArrowRight");
  await P.keyboard.press("Enter");
  check((await info()).group === "food", "Enter opens Food & drink");
  await P.keyboard.up("KeyI");
  check((await info()).open === "equip", "letting go of I inside a group keeps the wheel open");
  const thermos = (await info()).labels.indexOf("Thermos");
  await stepTo(thermos, "ArrowLeft");
  await P.keyboard.press("Enter");
  check((await info()).open === null, "Enter on the thermos closes the wheel");
  check(!!(await until(P, () => window.__levi.state.loot.pocket.find((q) => q.id === "thermos")?.n !== 2, null, 5000)), "a cup from the thermos");

  // ---- the emote wheel
  await P.keyboard.down("KeyY");
  await until(P, () => window.__levi.wheels.info.open === "emote");
  const emo = await info();
  const emoSeen = await walk("ArrowRight");
  check(covers(emoSeen, emo), `Right visits every emote (${emo.labels.length}: ${emoSeen.join(",")})`);
  await P.keyboard.press("Escape");
  await P.keyboard.up("KeyY");
  check((await info()).open === null, "Esc closes the emote wheel");

  // ---- E and a highlight made with the mouse (the frame's mouse deltas, as main.ts feeds them while a wheel is open)
  // empty pockets: a flat ring again
  await P.evaluate(() => {
    window.__levi.state.loot.pocket.length = 0;
  });
  await kit();
  await P.keyboard.down("KeyI");
  await until(P, () => window.__levi.wheels.info.open === "equip");
  await P.evaluate(() => window.__levi.wheels.filterMouse({ dx: 0, dy: -120 }));
  const mouseSel = (await info()).sel;
  check((await info()).labels[mouseSel] === "Sip beer", "the mouse pushed up highlights Sip beer");
  const sips0 = await P.evaluate(() => window.__levi.state.carry.hand?.sips);
  await P.keyboard.press("KeyE");
  check((await info()).open === "equip" && (await info()).sel === mouseSel, "E leaves a mouse-made highlight alone: the wheel stays open");
  check((await P.evaluate(() => window.__levi.state.carry.hand?.sips)) === sips0, "no sip taken by E");
  const ph = (await info()).labels.indexOf("Phone");
  await stepTo(ph, "ArrowRight");
  await P.keyboard.press("KeyE");
  check(!!(await until(P, () => window.__levi.phone.isOpen)), "arrows to Phone + E opens the phone");
  await P.keyboard.up("KeyI");
  await P.keyboard.press("Escape");
  check(!!(await until(P, () => !window.__levi.phone.isOpen)), "Esc closes the phone");
  await P.keyboard.down("KeyI");
  await until(P, () => window.__levi.wheels.info.open === "equip");
  await P.evaluate(() => window.__levi.wheels.filterMouse({ dx: 0, dy: -120 }));
  await P.keyboard.press("Enter");
  check((await info()).open === null, "Enter picks a mouse-made highlight");
  check(!!(await until(P, (s) => (window.__levi.state.carry.hand?.sips ?? 0) < s, sips0, 5000)), "a sip of beer");
  await P.keyboard.up("KeyI");

  // ---- swap in place
  const open = (w) => until(P, (x) => window.__levi.wheels.info.open === x, w, 3000);
  await P.keyboard.down("KeyI");
  check(!!(await open("equip")), "hold I: equipment");
  await press("ArrowRight");
  await P.keyboard.down("KeyY");
  let w = await info();
  check(w.open === "emote" && w.sel === -1 && w.labels.length === emo.labels.length, "Y in the equipment wheel swaps to the emotes, nothing highlighted");
  await P.keyboard.up("KeyI");
  w = await info();
  check(w.open === "emote" && (await P.evaluate(() => window.__levi.wheels.emote)) === 0, "letting go of I after the swap picks nothing");
  const y0 = await P.evaluate(() => window.__levi.state.player.y);
  await P.keyboard.down("Space");
  await P.keyboard.up("Space");
  const jumped = await until(P, (y) => window.__levi.state.player.y > y + 0.2 || !window.__levi.state.player.grounded, y0, 1000);
  check(!jumped && (await P.evaluate(() => window.__levi.wheels.isOpen)), "Space in the swapped wheel is no jump");
  await press("ArrowRight");
  await P.keyboard.down("KeyI");
  w = await info();
  check(w.open === "equip" && w.sel === -1, "I in the emote wheel swaps back, nothing highlighted");
  await P.keyboard.up("KeyY");
  check((await info()).open === "equip", "letting go of Y after swapping back picks nothing");
  await P.keyboard.up("KeyI");
  check(
    (await info()).open === null && (await P.evaluate(() => window.__levi.wheels.emote)) === 0,
    "letting go of I with nothing highlighted closes, nothing used",
  );
  // Tab swaps too, and the swapped wheel picks on letting go of Tab
  await P.keyboard.down("KeyY");
  await open("emote");
  await P.keyboard.down("Tab");
  check((await info()).open === "equip", "Tab in the emote wheel swaps to the equipment");
  await P.keyboard.up("KeyY");
  check((await info()).open === "equip", "letting go of Y after Tab swapped picks nothing");
  await P.keyboard.down("KeyY");
  check((await info()).open === "emote", "Y swaps back again");
  await P.keyboard.up("Tab");
  await press("ArrowRight");
  check((await info()).labels[(await info()).sel] === emo.labels[0], "the first emote highlighted");
  await P.keyboard.up("KeyY");
  check(!!(await until(P, () => window.__levi.wheels.emote === 1, null, 3000)), "letting go of Y plays the emote picked after the swaps");
  // no emotes on skis: Y leaves the equipment wheel as it is
  await P.evaluate(() => window.__levi.wheels.stop());
  await P.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
  check(!!(await until(P, () => window.__levi.state.player.mode === "ski", null, 5000)), "skis on");
  await P.keyboard.down("KeyI");
  check(!!(await open("equip")), "on skis: hold I opens the equipment wheel");
  const before = await info();
  await P.keyboard.down("KeyY");
  w = await info();
  check(w.open === "equip" && w.labels.join() === before.labels.join(), "on skis Y does not swap to emotes: the equipment wheel stays");
  await P.keyboard.up("KeyY");
  check((await info()).open === "equip", "letting go of Y there does nothing");
  await P.keyboard.press("Escape");
  await P.keyboard.up("KeyI");
  await P.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
  check(!!(await until(P, () => window.__levi.state.player.mode === "walk", null, 5000)), "skis off");

  // ---- the arrows walk again once the wheel is closed
  const at2 = await pos();
  await P.keyboard.down("ArrowUp");
  const walked = await until(P, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) > 0.5, at2, 5000);
  await P.keyboard.up("ArrowUp");
  check(!!walked, "Up walks once the wheels are closed");
  checkNoErrors("wheels", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
