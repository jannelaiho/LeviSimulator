// The emote and equipment wheels from the keyboard, one player, offline, with real key presses:
//   - hold I with a full set of equipment (9 slots): Right / Left step round the ring one slot per press, visit every
//     usable slot, skip the greyed ones, wrap; Down / Up do the same; the player does not move while the wheel is open
//   - the phone (the 5th slot, which the old arrow-points-at-an-angle wheel could not reach) picked with arrows + Enter
//   - two things in the pockets (11 entries, a ring of groups): arrows reach every group, Enter opens one, arrows
//     reach every entry in it, Esc goes back; the thermos picked from "Food & drink" with arrows + Enter only
//   - the emote wheel (Y): arrows visit every emote
//   - after closing, the arrows walk again
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, watchErrors, checkNoErrors, boot } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const P = watchErrors(await ctx.newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(P, { query: "&lowgfx=1" });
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
  while ((await info()).sel !== phone) await press("ArrowRight");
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
    while ((await info()).sel !== g) await press("ArrowRight");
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
  while ((await info()).sel !== food) await press("ArrowRight");
  await P.keyboard.press("Enter");
  check((await info()).group === "food", "Enter opens Food & drink");
  await P.keyboard.up("KeyI");
  check((await info()).open === "equip", "letting go of I inside a group keeps the wheel open");
  const thermos = (await info()).labels.indexOf("Thermos");
  while ((await info()).sel !== thermos) await press("ArrowLeft");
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
