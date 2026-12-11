// Things that do something: warming up at a fire basket (coat chill falls faster than at a control spot
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, shot, watchErrors, checkNoErrors, boot, sharedClock, worldTo, simWait } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  await boot(page);
  const A = page;
  check(await A.evaluate(() => !!window.__leviThings), "the things are in the game");
  const tp = (x, z, yaw) =>
    A.evaluate(
      (a) => {
        window.__levi.commands.push({ type: "teleport", ...a });
        window.__levi.rig.yaw = a.yaw;
      },
      { x, z, yaw },
    );
  // every prompt, before the side guide covers a part or a standing prompt fades
  const prompt = () => A.evaluate(() => window.__leviPromptAll());
  // on a slow machine a prompt can take a while to settle on the new target: wait for the one expected
  const promptLike = async (re, ms = 4000) =>
    (await until(A, (src) => new RegExp(src, "i").test(window.__leviPromptAll()) && window.__leviPromptAll(), re.source, ms)) || (await prompt());
  // E down and up in one task: on software WebGL a frame can outlast the hold time between two separate key events
  const tapE = () =>
    A.evaluate(() => {
      for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { code: "KeyE", key: "e" }));
    });
  const standAt = async (x, z, a, d) => {
    await tp(x + Math.sin(a) * d, z + Math.cos(a) * d, a);
    await simWait(A, 0.7);
  };

  const info = await A.evaluate(() => {
    const t = window.__leviThings;
    const placed = {},
      heat = {};
    for (const p of t.placed) placed[p.name] = (placed[p.name] ?? 0) + 1;
    for (const h of t.heat) heat[h.kind] = (heat[h.kind] ?? 0) + 1;
    return {
      atm: t.machines.filter((m) => m.kind === "atm").length,
      vend: t.machines.filter((m) => m.kind === "vend").length,
      boards: t.boards.map((b) => b.kind),
      placed,
      heat,
    };
  });
  console.log("things:", JSON.stringify(info));
  check(info.atm >= 2 && info.vend >= 2, `machines placed (ATMs ${info.atm}, vending ${info.vend})`);
  check((info.heat.basket ?? 0) >= 4, `fire baskets register heat (${JSON.stringify(info.heat)})`);

  const chillRun = async (x, z) => {
    await tp(x, z, 0);
    await simWait(A, 0.8);
    await A.evaluate(() => {
      window.__levi.state.coat = { at: null, name: "", ticket: 0, day: 0, chill: 80, sweat: 0, warned: false, was: null, stage: 3, cd: 0 };
    });
    await simWait(A, 2);
    return A.evaluate(() => ({ chill: window.__levi.state.coat.chill, heat: window.__levi.state.things?.heat ?? 0 }));
  };
  const fire = await A.evaluate(() => {
    const p = window.__levi.state.player;
    return window.__leviThings.heat.filter((h) => h.kind === "basket").sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  });
  const atFire = await chillRun(fire.x + 1.3, fire.z);
  const away = await chillRun(fire.x + 80, fire.z + 80);
  console.log("fire", JSON.stringify(atFire), "control", JSON.stringify(away));
  check(atFire.heat > 0.2 && away.heat === 0, `heat by the fire ${atFire.heat.toFixed(2)}, none at the control spot`);
  check(
    80 - atFire.chill > 80 - away.chill + 3,
    `the chill falls faster by the fire (${(80 - atFire.chill).toFixed(1)} vs ${(80 - away.chill).toFixed(1)} in 2 s)`,
  );
  await A.evaluate(() => {
    window.__levi.state.coat.chill = 0;
  });

  const atm = await A.evaluate(() => window.__leviThings.machines.find((m) => m.kind === "atm"));
  await standAt(atm.x, atm.z, atm.yaw, 0.9);
  const ap = await promptLike(/Rahaa/);
  check(/Rahaa/.test(ap), `prompt at the ATM (${JSON.stringify(ap)})`);
  await A.keyboard.press("KeyE");
  const menuUp = await until(A, () => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes("atm:balance"), null, 4000);
  check(!!menuUp, "E opens the ATM wheel");
  await shot(A, "atm_menu");
  const m0 = await A.evaluate(() => window.__levi.state.stats.money);
  const pickSlot = async (re) => {
    const i = await A.evaluate((src) => window.__levi.choice.info.labels.findIndex((l) => new RegExp(src).test(l)), re);
    if (i < 0) return null;
    const label = (await A.evaluate(() => window.__levi.choice.info.labels))[i] ?? "";
    await A.keyboard.press(i === 9 ? "Digit0" : `Digit${i + 1}`);
    return label;
  };
  const wd = await pickSlot("Withdraw €");
  const amount = Number(/€(\d+)/.exec(wd ?? "")?.[1] ?? NaN);
  const m1 = (await until(A, (m0) => window.__levi.state.stats.money !== m0 && window.__levi.state.stats.money, m0, 3000)) || m0;
  check(amount > 0 && Math.round(m1 - m0) === amount - 2, `withdraw €${amount} (−€2 fee): money ${m0} → ${m1}`);
  const said = await until(
    A,
    () => {
      const t = [...document.querySelectorAll(".toasts .toast:not(.out)")].find((e) => /counts out/.test(e.textContent));
      const w = document.querySelector(".rwheel.choice")?.getBoundingClientRect();
      if (!t || !w || !window.__levi.choice.isOpen) return null;
      const r = t.getBoundingClientRect();
      return { text: t.textContent, clear: r.top >= w.bottom || r.bottom <= w.top, visible: getComputedStyle(t).visibility !== "hidden" };
    },
    null,
    3000,
  );
  check(!!said && said.clear && said.visible, `the withdrawal is answered with the wheel open, below it (${JSON.stringify(said)})`);
  await shot(A, "atm_answer");
  const again = await A.evaluate(() => {
    const c = window.__levi.choice.info;
    const i = c.ids.indexOf("atm:limit");
    return c.open && i >= 0 && c.off[i] ? `${c.labels[i]} (${c.subs[i]})` : JSON.stringify(c);
  });
  check(/limit used up/.test(again), `the wheel stays open and a second withdrawal the same day is greyed out (${again})`);
  await A.keyboard.press("Escape");
  await A.waitForTimeout(300);

  const vend = await A.evaluate(() => window.__leviThings.machines.find((m) => m.kind === "vend"));
  await standAt(vend.x, vend.z, vend.yaw, 0.9);
  const vp = await promptLike(/Vending|Thump/);
  check(/Vending|Thump/.test(vp), `prompt at the vending machine (${JSON.stringify(vp)})`);
  await A.keyboard.press("KeyE");
  await until(A, () => window.__levi.choice.info.open && window.__levi.choice.info.ids.length > 0, null, 4000);
  await shot(A, "vending_menu");
  const v0 = await A.evaluate(() => window.__levi.state.stats.money);
  await pickSlot("Hand warmers");
  await until(A, (v0) => window.__levi.state.stats.money !== v0 || !!window.__levi.state.things?.jam, v0, 3000);
  let vs = await A.evaluate(() => ({
    money: window.__levi.state.stats.money,
    warmers: window.__levi.state.things?.warmers ?? 0,
    jam: window.__levi.state.things?.jam ?? null,
  }));
  if (vs.jam) {
    for (let i = 0; i < 8 && vs.jam; i++) {
      await A.keyboard.press("KeyE");
      await A.waitForTimeout(400);
      vs = await A.evaluate(() => ({
        money: window.__levi.state.stats.money,
        warmers: window.__levi.state.things?.warmers ?? 0,
        jam: window.__levi.state.things?.jam ?? null,
      }));
    }
    check(!vs.jam, "a jammed machine gives up after a few thumps");
  }
  check(Math.round(v0 - vs.money) === 3 && vs.warmers > 0, `hand warmers bought for €3 (money ${v0} → ${vs.money}, warmers ${vs.warmers})`);
  if (await A.evaluate(() => window.__levi.choice.info.open)) await A.keyboard.press("Escape");

  const nearest = (name) =>
    A.evaluate((n) => {
      const p = window.__levi.state.player;
      return (
        window.__leviThings.placed.filter((q) => q.name === n).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0] ?? null
      );
    }, name);
  const tryProp = async (name, d, pre, ok, label) => {
    const q = await nearest(name);
    if (!check(!!q, `a ${name} placed`)) return;
    if (pre) await A.evaluate(pre);
    for (const a of [q.yaw, q.yaw + Math.PI / 2, q.yaw - Math.PI / 2, q.yaw + Math.PI]) {
      await standAt(q.x, q.z, a, d);
      const pr = await promptLike(label, 1500);
      if (!label.test(pr)) continue;
      await A.keyboard.press("KeyE");
      const got = await until(A, ok, null, 3000);
      check(!!got, `${name}: "${pr}" works`);
      return;
    }
    check(false, `${name}: no "${label}" prompt (last ${JSON.stringify(await prompt())})`);
  };
  await tryProp("mailboxes", 0.9, null, () => (window.__levi.state.things?.mailN ?? 0) > 0, /mailbox/i);
  await tryProp(
    "outhouses",
    1.3,
    () => {
      window.__levi.state.stats.bladder = 60;
    },
    () => window.__levi.state.stats.bladder < 5 || /VARATTU|Locked/.test(document.body.innerText),
    /outhouse/i,
  );
  await tryProp("woodpiles", 0.95, null, () => window.__levi.state.things?.logs === 1, /log/i);
  // lights out, lying down in the snow is on offer anywhere outdoors: it must not take Hold E from the log, so the
  const aurora = async (on) => {
    await sharedClock(A);
    await worldTo(A, (on ? 21 : 13) * 60);
    await A.evaluate((on) => {
      window.__leviWeather.force = on ? { activity: 1, cloud: 0, snow: 0 } : { activity: 0 };
    }, on);
    const sky = await until(A, (on) => window.__leviWeather.aurora > 0.3 === on, on, 3000);
    check(!!sky, `the aurora is ${on ? "out" : "not out"} (${await A.evaluate(() => window.__leviWeather.aurora.toFixed(2))})`);
  };
  const door = await A.evaluate((f) => {
    const v = window.__levi.world.features.venues
      .filter((q) => Math.hypot(q.door[0] - f.x, q.door[1] - f.z) < 4)
      .sort((a, b) => Math.hypot(a.door[0] - f.x, a.door[1] - f.z) - Math.hypot(b.door[0] - f.x, b.door[1] - f.z))[0];
    return v ? { x: v.door[0], z: v.door[1], out: Math.atan2(v.door[0] - v.x, v.door[1] - v.z), name: v.name } : null;
  }, fire);

  const spot = await A.evaluate(() => {
    let best = null;
    for (const h of window.__leviThings.heat.filter((q) => q.kind === "basket"))
      for (const s of window.__seats.seatsNear(h.x, h.z, 6))
        for (let i = 0; i < window.__seats.slotsOf(s); i++)
          for (const d of [0.6, 0.8, 1, 1.2]) {
            const hip = window.__seats.slotAt(s, i),
              x = hip.x - Math.sin(s.yaw) * d,
              z = hip.z - Math.cos(s.yaw) * d,
              f = Math.hypot(x - h.x, z - h.z);
            if (f > 2.5 && f < 3.1 && (!best || Math.abs(f - 2.8) < Math.abs(best.fire - 2.8)))
              best = { x, z, yaw: s.yaw + Math.PI, d, fire: +f.toFixed(2), seat: `${s.key}:${i}` };
          }
    return best;
  });
  check(!!door, `a venue door beside the fire basket (${door?.name})`);
  check(!!spot, `a bench with a fire basket 2.5-3.1 m from the spot in front of it (${JSON.stringify(spot)})`);
  for (const on of [false, true]) {
    await aurora(on);
    const sky = on ? "aurora out" : "no aurora";
    if (door) {
      await standAt(door.x, door.z, door.out, 1.5);
      const dp = await promptLike(/^E: Enter\b.*Hold E: Throw/);
      check(
        /^E: Enter\b/.test(dp) && /HOLD E: Throw the log on the fire/i.test(dp),
        `${sky}: facing the door with a log: E enters, Hold E is the log (${JSON.stringify(dp)})`,
      );
    }
    if (spot) {
      await tp(spot.x, spot.z, spot.yaw);
      await simWait(A, 0.7);
      const bp = await promptLike(/^E: Sit down.*Hold E: Throw/);
      const feedT = await A.evaluate(() => window.__leviTargets().find((q) => q.id === "things:feed") ?? null);
      check(!!feedT && feedT.d > 2, `${sky}: the fire's reach is from its rim (${JSON.stringify(feedT)})`);
      check(
        /^E: Sit down/.test(bp) && /HOLD E: Throw the log on the fire/i.test(bp),
        `${sky}: facing a bench near the fire: E sits, Hold E is the log (${JSON.stringify(bp)})`,
      );
    }
  }
  await standAt(fire.x, fire.z, Math.PI / 2, 1.6);
  const fp = await promptLike(/^E: Throw the log on the fire/);
  if (check(/^E: Throw the log on the fire/i.test(fp), `E at the fire with a log throws it on (${JSON.stringify(fp)})`)) {
    // Hold E here enters the door
    await tapE();
    check(
      !!(await until(A, (id) => (window.__levi.state.things?.fed?.[id] ?? 0) > window.__levi.state.time, fire.id, 3000)),
      "the fed fire burns bigger for a while",
    );
  }
  if (door) {
    await standAt(door.x, door.z, door.out, 1.5);
    const dp = await promptLike(/^E: Enter\b/);
    check(
      /^E: Enter\b/.test(dp) && !/Lie in the snow/i.test(dp),
      `aurora out, no log: facing the door, the prompt is only the door, not the lie-down (${JSON.stringify(dp)})`,
    );
  }
  await A.evaluate(() => {
    window.__leviWeather.force = {};
  });

  const board = await A.evaluate(() => {
    const t = window.__leviThings,
      p = window.__levi.state.player;
    const l = t.boards
      .slice()
      .sort((a, b) => (a.kind === "notice" ? 0 : 1) - (b.kind === "notice" ? 0 : 1) || Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    return l[0] ?? null;
  });
  if (check(!!board, `a readable board (${board?.kind})`)) {
    let opened = false;
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      await standAt(board.x, board.z, a, 1.6);
      if (/Read the/.test(await promptLike(/Read the/, 1500))) {
        opened = true;
        break;
      }
    }
    check(opened, `"Read the …" prompt at the board (${JSON.stringify(await prompt())})`);
    if (opened) {
      await tapE();
      const isOpen = board.kind === "notice" ? () => window.__leviThings.boardOpen : () => !!window.__levi.maps?.big.debugState().open;
      check(!!(await until(A, isOpen, null, 3000)), `E opens the ${board.kind === "notice" ? "notice" : "map"}`);
      await shot(A, "board_open");
      await A.waitForTimeout(300);
      await A.keyboard.press("KeyE");
      check(!!(await until(A, `!(${isOpen.toString()})()`, null, 3000)), "E closes it again");
    }
  }
  const notice = await A.evaluate(() => window.__leviThings.notice(window.__levi.state));
  check(notice.lines.length >= 4 && notice.lines.some((l) => /LIFTS/.test(l.head)), `notice board text (${notice.lines.map((l) => l.head).join(", ")})`);

  checkNoErrors("A", A);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
