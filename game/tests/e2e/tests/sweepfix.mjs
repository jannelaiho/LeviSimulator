// (sweepfix)(bum) Small fixes from the interaction sweep, one player, offline:
//   - a long counter (the shop) on the choice wheel: groups first, arrows / Enter reach the cigarettes in theirs
//   - every failed light-up says so; Q without skis: "Butt-slide" on a slope, nothing on a street
//   - slalom: Hold E gives up the run
//   - reindeer derby: a steady camera driving out of the start at a low frame rate
//   - thrown out by the bouncer: the door stays shut
//   - coat check: the second E at the exit leaves
//   - hotel bed: E stands you up
//   - (bum) bum a cigarette from a smoker, asking twice is refused, kids / poliisi are never offered, an NPC asks you
import { chromium } from "playwright";
import { GPU_ARGS, SLACK, check, exception, finish, until, untilNode, shot, watchErrors, checkNoErrors, boot, simWait } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const P = watchErrors(await ctx.newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close()); // offline: the test sets the clock
  await boot(P, { query: "&lowgfx=1" });
  const S = () => P.evaluate(() => window.__levi.state);
  const prompt = () => P.evaluate(() => (document.querySelector(".hud-prompt")?.innerText ?? "").replace(/\s+/g, " "));
  const tp = (x, z, yaw = 0) =>
    P.evaluate(
      (a) => {
        window.__levi.commands.push({ type: "teleport", ...a });
        window.__levi.rig.yaw = a.yaw;
      },
      { x, z, yaw },
    );
  /** the prompt line once it matches `re` (in-page source of a RegExp), or null */
  const promptIs = (re, ms = 5000) =>
    until(
      P,
      (re) => {
        const t = (document.querySelector(".hud-prompt")?.innerText ?? "").replace(/\s+/g, " ");
        return new RegExp(re).test(t) && t;
      },
      re,
      ms,
    );
  /** teleported: the player stands at (x, z) and the prompt line has had a moment of sim time to follow */
  const arrived = async (x, z) => {
    await until(P, (a) => Math.hypot(window.__levi.state.player.x - a.x, window.__levi.state.player.z - a.z) < 2, { x, z }, 5000);
    await simWait(P, 0.5);
  };
  const toasts = [];
  await P.exposeFunction("__sfToast", (t) => toasts.push(t));
  // every sim toast (s.events) as it is pushed
  await P.evaluate(() => {
    const hook = () => {
      const ev = window.__levi.state.events;
      if (ev.__sf) return;
      const push = ev.push.bind(ev);
      // plus an in-page copy, counted without the binding round trip
      ev.push = (...a) => {
        for (const e of a) {
          window.__sfToast(e.text);
          (window.__sfLines ??= []).push(e.text);
        }
        return push(...a);
      };
      ev.__sf = true;
    };
    hook();
    setInterval(hook, 100);
  });
  const said = () => toasts.splice(0);
  await P.evaluate(() => {
    const s = window.__levi.state;
    s.stats.money = 500;
    s.time = Math.floor(s.time / 1440) * 1440 + 14 * 60;
  });
  const venue = (pred) =>
    P.evaluate((src) => {
      const f = new Function("v", "return " + src);
      const v = window.__levi.world.features.venues.find((v) => f(v) && window.__levi.interiors.entry(v.id));
      return v ? { id: v.id, name: v.name, kind: v.kind, door: v.door, x: v.x, z: v.z } : null;
    }, pred);
  /** refused: a refusal line expected (the door stays shut) - stop at it (then 2 s more inside-or-not) instead of the 24 s entry timeout */
  async function enter(v, refused) {
    const dx = v.door[0] - v.x,
      dz = v.door[1] - v.z,
      dl = Math.hypot(dx, dz) || 1;
    for (const k of [2, 1.2, 2.8]) {
      await tp(v.door[0] + (dx / dl) * k, v.door[1] + (dz / dl) * k, Math.atan2(dx, dz));
      await P.waitForTimeout(600);
      if (/Enter/.test(await prompt())) break;
    }
    await P.keyboard.press("KeyE");
    if (refused) {
      const inside = (id) => P.evaluate((id) => window.__levi.state.interior?.id === id, id);
      await untilNode(async () => toasts.some((t) => refused.test(t)) || (await inside(v.id)), 6000);
      await P.waitForTimeout(2000);
      return (await inside(v.id)) || null;
    }
    return until(P, (id) => window.__levi.state.interior?.id === id, v.id, 6000);
  }
  async function leave() {
    if (!(await S()).interior) return;
    await P.evaluate(() => {
      const c = window.__levi.state.coat;
      if (c) c.at = null;
      window.__levi.commands.push({ type: "leave" });
    });
    await until(P, () => !window.__levi.state.interior, null, 4000);
  }
  /** walk up to an interior point (kind) and look at it */
  async function goPoint(kind) {
    const pt = await P.evaluate((kind) => {
      const L = window.__levi;
      const e = L.interiors.entry(L.state.interior.id);
      const p = e.lay.points.find((p) => p.kind === kind);
      return p ? { x: p.x, z: p.z, r: p.r, sp: e.lay.spawn } : null;
    }, kind);
    if (!pt) return null;
    const ax = pt.sp.x - pt.x,
      az = pt.sp.z - pt.z,
      al = Math.hypot(ax, az) || 1,
      off = Math.min(0.5, pt.r * 0.4);
    const wx = pt.x + (ax / al) * off,
      wz = pt.z + (az / al) * off;
    await P.evaluate((a) => window.__levi.commands.push({ type: "interiorWarp", ...a }), { x: wx, z: wz, yaw: Math.atan2(-(pt.x - wx), -(pt.z - wz)) });
    await P.waitForTimeout(900);
    return pt;
  }

  // ---------------------------------------------------------------- 1. a long menu from the keyboard (the shop)
  const shop = await venue('v.kind === "shop"');
  if (check(!!shop && (await enter(shop)), `entered the shop (${shop?.name})`)) {
    await goPoint("counter");
    await P.keyboard.press("KeyE");
    // the shop's counter is long: a ring of groups first, every slot on a number key
    const top = await until(P, () => window.__levi.choice.info.open && window.__levi.choice.info.ids.length > 0 && window.__levi.choice.info, null, 4000);
    const gi = top ? top.ids.indexOf("group:shop") : -1;
    check(
      !!top && gi >= 0 && top.labels.length <= 10,
      `shop wheel: ${top?.labels.length} slots on the first ring, cigarettes under "${top?.labels[gi]}" at #${gi + 1}`,
    );
    if (gi >= 0) {
      const C = () => P.evaluate(() => window.__levi.choice.info);
      const stepTo = async (i) => {
        for (let k = 0; k < 12 && (await C()).sel !== i; k++) await P.keyboard.press("ArrowDown");
        return (await C()).sel === i;
      };
      check(await stepTo(gi), `arrows highlight the group (#${gi + 1})`);
      await P.keyboard.press("Enter");
      const inside = await until(P, () => window.__levi.choice.info.group === "shop" && window.__levi.choice.info, null, 2000);
      const ci = inside ? inside.ids.indexOf("smokes") : -1;
      check(ci >= 0, `Enter opens the group: ${JSON.stringify(inside?.labels)}`);
      check(await stepTo(ci), `arrows highlight the cigarettes (#${ci + 1})`);
      await shot(P, "menu_keyboard");
      const cigs0 = (await S()).carry?.cigs ?? 0;
      await P.keyboard.press("Enter");
      check(!!(await until(P, (c) => (window.__levi.state.carry?.cigs ?? 0) > c, cigs0, 3000)), "Enter buys the highlighted item (cigarettes)");
      // W / S move it too, E picks it (the counter stays open, in the same group, for another purchase)
      await P.keyboard.press("KeyW");
      await P.keyboard.press("KeyS");
      const m0 = (await S()).stats.money;
      await P.keyboard.press("KeyE");
      check(
        !!(await until(P, (m) => window.__levi.state.stats.money < m, m0, 3000)) &&
          !!(await until(P, () => window.__levi.choice.info.open && window.__levi.choice.info.group === "shop", null, 1000)),
        "W/S + E picks the highlight, the wheel stays open in the group",
      );
      await P.keyboard.press("Escape");
      check(!!(await until(P, () => window.__levi.choice.info.open && window.__levi.choice.info.group === null, null, 2000)), "Esc goes back to the groups");
      await P.keyboard.press("Escape");
      check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "Esc again leaves the counter");
      await P.keyboard.press("Digit2");
      await P.waitForTimeout(300);
      check(!(await P.evaluate(() => window.__levi.choice.info.open)), "number keys do nothing with no wheel open");
    }
  }
  await leave();

  // ---------------------------------------------------------------- 2. lighting up: every miss says so
  await tp(-1456, -1722, 0);
  await P.waitForTimeout(800);
  const light = await P.evaluate(async (slack) => {
    const L = window.__levi,
      s = L.state;
    s.stats.intox = 70; // drunk: plenty of misses (not so drunk that a blackout swallows the commands)
    // one light-up at a time: wait for the sim to take the command (lightSeq moves) instead of a fixed 300 ms,
    // which under load let the next try's reset (smoke = null) land before the last command ran and miscounted; each
    // miss is matched with the line pushed in the same tick
    const FAIL_LINE = /Click|lighter|wind|filter|fish it out|upside down/i;
    let tries = 0,
      miss = 0,
      lines = 0,
      stuck = 0;
    for (let i = 0; i < 16; i++) {
      if (s.blackout || s.player.mode !== "walk") break;
      s.carry.smoke = null;
      s.carry.hand = null;
      s.carry.cigs = 5;
      const seq = s.carry.lightSeq;
      const n0 = (window.__sfLines ??= []).length;
      L.commands.push({ type: "carry", cmd: { a: "use", smoke: true } });
      const t0 = performance.now();
      while (s.carry.lightSeq === seq && performance.now() - t0 < 2000 * slack) await new Promise((r) => setTimeout(r, 20));
      if (s.carry.lightSeq === seq) {
        stuck++;
        continue;
      }
      tries++;
      if (!s.carry.smoke) {
        miss++;
        if (window.__sfLines.slice(n0).some((t) => FAIL_LINE.test(t))) lines++;
      }
    }
    s.stats.intox = 0;
    s.carry.smoke = null;
    return { tries, miss, lines, stuck, mode: s.player.mode, blackout: !!s.blackout };
  }, SLACK);
  said();
  check(
    light.tries >= 8 && light.miss >= 1 && light.lines === light.miss,
    `every failed light-up gives a line (${light.miss} misses / ${light.tries} tries, ${light.lines} with a line; ${JSON.stringify(light)})`,
  );

  // ---------------------------------------------------------------- 3. Q without skis: butt-slide only on a slope
  const spots = await P.evaluate(() => {
    const L = window.__levi,
      w = L.world;
    let slope = null,
      road = null;
    for (const pi of w.features.pistes) {
      if (pi.type !== "downhill" || pi.area) continue;
      const [x, z] = pi.points[Math.floor(pi.points.length / 2)];
      if (!w.isOnRoad(x, z)) {
        slope = { x, z };
        break;
      }
    }
    for (const r of w.features.roads) {
      const [x, z] = r.points[0];
      if (w.isOnRoad(x, z) && !w.pisteAt(x, z)) {
        road = { x, z };
        break;
      }
    }
    return { slope, road };
  });
  await P.evaluate(() => {
    const s = window.__levi.state;
    s.stats.hasSkis = false;
    s.carry.cigs = 0;
  });
  if (spots.road) {
    await tp(spots.road.x, spots.road.z);
    await arrived(spots.road.x, spots.road.z);
    const q = await prompt();
    await P.keyboard.press("KeyQ");
    await simWait(P, 0.5);
    check(!/Butt-slide/.test(q) && (await S()).player.mode === "walk", `street, no skis: no butt-slide prompt, Q does nothing (${JSON.stringify(q)})`);
  }
  if (check(!!spots.slope, "found a piste spot")) {
    await tp(spots.slope.x, spots.slope.z);
    const q = (await promptIs("Q\\W*: Butt-slide")) || (await prompt());
    check(/Q\W*: Butt-slide/.test(q), `slope, no skis: Q prompt says Butt-slide (${JSON.stringify(q)})`);
    await P.keyboard.press("KeyQ");
    check(!!(await until(P, () => window.__levi.state.player.butt, null, 2000)), "Q there starts the butt-slide");
    await P.keyboard.press("KeyQ");
    await until(P, () => window.__levi.state.player.mode === "walk", null, 2000);
  }
  await P.evaluate(() => {
    window.__levi.state.stats.hasSkis = true;
  });

  // ---------------------------------------------------------------- 4. slalom: Hold E gives up
  const sl = await P.evaluate(() => {
    const L = window.__levi,
      r = L.events.rules,
      t0 = L.state.time;
    for (let d = 0; d < 4; d++) {
      const day = Math.floor(t0 / 1440) + d;
      const h = r.plan(day).find((h) => h.kind === "slalom");
      if (h) return { start: h.start, office: r.P.slalom.office };
    }
    return null;
  });
  if (check(!!sl, "a slalom happening in the next days")) {
    await P.evaluate((t) => {
      window.__levi.state.time = t + 2;
    }, sl.start);
    await tp(sl.office[0] + 2, sl.office[1] + 2, Math.atan2(2, 2));
    await arrived(sl.office[0] + 2, sl.office[1] + 2);
    const pr = await prompt();
    await P.keyboard.press("KeyE");
    const reg = await until(P, () => !!window.__levi.state.happenings?.run, null, 3000);
    if (check(!!reg, `registered for the slalom (${JSON.stringify(pr)})`)) {
      const pr2 = (await promptIs("[Gg]ive up the run")) || (await prompt());
      check(/give up the run/i.test(pr2), `racing: the prompt offers Hold E: give up (${JSON.stringify(pr2)})`);
      said();
      await P.keyboard.down("KeyE");
      await simWait(P, 0.8);
      await P.keyboard.up("KeyE");
      const gone = await until(P, () => !window.__levi.state.happenings?.run, null, 2000);
      check(!!gone && said().some((t) => /DNF/.test(t)), "Hold E: the run ends with a DNF line");
    }
    await P.evaluate(() => {
      const s = window.__levi.state;
      s.time = Math.floor(s.time / 1440) * 1440 + 14 * 60;
      if (s.player.mode === "ski") window.__levi.commands.push({ type: "toggleSkis" });
    });
    await P.waitForTimeout(400);
  }

  // ---------------------------------------------------------------- 4b. reindeer derby: a steady camera
  // Driving out of the start at ~15 frames a second (several sim steps a frame), past the start banner's pole: the
  // driver is drawn at the sled's height on every frame (DERBY_SINK m; was up to 0.5 m low on frames with two or more
  // steps, and the camera bobbed with it), the camera's pitch changes by at most DERBY_PITCH degrees a frame on the
  // flat course and its direction by at most DERBY_TURN degrees a second (it slammed into the driver's back, ~50
  // degrees in one frame, as its boom swept past the pole).
  const DERBY_SINK = 0.02;
  const DERBY_PITCH = 1;
  const DERBY_TURN = 200;
  const dy = await P.evaluate(() => {
    const L = window.__levi,
      r = L.events.rules,
      s = L.state;
    const h = r.plan(Math.floor(s.time / 1440) + 1).find((h) => h.kind === "derby");
    if (!h) return null;
    const D = r.P.derby;
    // the herder stands a quarter of the way from the tent to the start line
    const hx = D.tent[0] + (D.start[0] - D.tent[0]) * 0.25,
      hz = D.tent[1] + (D.start[1] - D.tent[1]) * 0.25;
    return { start: h.start, x: hx, z: hz, lake: D.lake };
  });
  if (check(!!dy, "a reindeer derby on the plan today")) {
    await P.evaluate((t) => {
      window.__levi.state.time = t + 10;
    }, dy.start);
    await tp(dy.x + 2, dy.z + 2, Math.atan2(2, 2));
    await until(P, () => /reindeer heat/i.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 4000);
    await P.keyboard.press("KeyE");
    const signed = await until(P, () => !!window.__levi.events.rules.sledStatus(window.__levi.state), null, 3000);
    if (check(!!signed, "signed up for a derby heat at the herders' tent")) {
      // heats run on the wall clock: bring this one forward to start in a second
      await P.evaluate(() => {
        const L = window.__levi,
          R = L.events.rules;
        const off = Math.max(0, R.sledStatus(L.state).wait - 1);
        R.clock = () => Date.now() / 1000 + off;
      });
      await until(P, () => (window.__levi.events.rules.sledStatus(window.__levi.state)?.wait ?? 1) <= 0, null, 4000);
      const cdp = await ctx.newCDPSession(P);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await P.evaluate(() => {
        const L = window.__levi,
          d = new L.camera.position.constructor();
        const rec = (window.__derbyCam = { on: true, pitch: 0, turn: 0, frames: 0, at: 0, sink: 0 });
        let last = null,
          lastT = 0;
        const f = (ts) => {
          if (!rec.on) return;
          L.camera.getWorldDirection(d);
          const sink = Math.abs(L.avatar.root.position.y - L.state.player.y);
          if (sink > rec.sink) rec.sink = sink;
          if (last) {
            const pitch = (Math.abs(Math.asin(d.y) - Math.asin(last.y)) * 180) / Math.PI;
            const turn = (Math.acos(Math.min(1, d.dot(last))) * 180) / Math.PI / ((ts - lastT) / 1000);
            if (pitch > rec.pitch) rec.pitch = pitch;
            if (turn > rec.turn) {
              rec.turn = turn;
              rec.at = rec.frames;
            }
            rec.frames++;
          } else last = d.clone();
          last.copy(d);
          lastT = ts;
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      // drive like a player: W, and steer at the first marker with A / D
      const steer = { KeyA: false, KeyD: false };
      await P.keyboard.down("KeyW");
      const t0 = Date.now();
      while (Date.now() - t0 < 5000) {
        const d = await P.evaluate(() => {
          const R = window.__levi.events.rules,
            r = R.sledStatus(window.__levi.state);
          if (!r) return 0;
          const c = R.derbyCp(r.next);
          const a = Math.atan2(-(c[0] - r.x), -(c[1] - r.z)) - r.yaw;
          return Math.atan2(Math.sin(a), Math.cos(a));
        });
        for (const [k, on] of [
          ["KeyD", d < -0.06],
          ["KeyA", d > 0.06],
        ]) {
          if (on !== steer[k]) await (on ? P.keyboard.down(k) : P.keyboard.up(k));
          steer[k] = on;
        }
        await P.waitForTimeout(50);
      }
      for (const k of ["KeyW", "KeyA", "KeyD"]) await P.keyboard.up(k);
      const cam = await P.evaluate(() => {
        const c = window.__derbyCam;
        c.on = false;
        return { pitch: +c.pitch.toFixed(2), turn: Math.round(c.turn), frames: c.frames, at: c.at, sink: +c.sink.toFixed(3) };
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      check(cam.frames > 30, `derby: ${cam.frames} frames recorded while driving out of the start`);
      check(cam.sink <= DERBY_SINK, `derby: the driver is drawn at the sled's height (worst ${cam.sink} m off, at most ${DERBY_SINK})`);
      check(cam.pitch <= DERBY_PITCH, `derby: camera pitch changes at most ${DERBY_PITCH}° a frame (worst ${cam.pitch}°)`);
      check(cam.turn <= DERBY_TURN, `derby: camera turns at most ${DERBY_TURN}°/s (worst ${cam.turn}°/s, frame ${cam.at})`);
    }
    // walk away from the sled: you let go of the reins
    await tp(dy.x + 30, dy.z + 30, 0);
    await until(P, () => !window.__levi.events.rules.sledStatus(window.__levi.state), null, 3000);
    await P.evaluate(() => {
      const s = window.__levi.state;
      s.time = Math.floor(s.time / 1440) * 1440 + 14 * 60;
    });
    await P.waitForTimeout(400);
  }

  // ---------------------------------------------------------------- 5. thrown out: the door stays shut
  const bar = await venue('v.kind === "bar"');
  if (check(!!bar && (await enter(bar)), `entered ${bar?.name}`)) {
    await P.evaluate(() => window.__levi.commands.push({ type: "brawl", cmd: { a: "eject" } }));
    const out = await until(P, () => !window.__levi.state.interior && window.__levi.state.player.mode === "walk", null, 15000);
    check(!!out && said().some((t) => /Thrown out/.test(t)), "the bouncer throws you out");
    // back on your feet: thrown face first into the snow, down for a few seconds (state.brawl.downT)
    check(!!(await until(P, () => !(window.__levi.state.brawl?.downT > 0), null, 8000)), "back on your feet after being thrown out");
    await simWait(P, 0.3);
    const again = await enter(bar, /You again\? Ei/);
    check(!again && said().some((t) => /You again\? Ei/.test(t)), "walking straight back in: refused at the door");
    await P.evaluate((id) => {
      const b = window.__levi.state.brawl;
      if (b?.barOut) delete b.barOut[id];
      if (b?.bans) delete b.bans[id];
    }, bar.id);
  }
  await leave();

  // ---------------------------------------------------------------- 6. coat check: the second E at the exit leaves
  const club = await P.evaluate(() => {
    const L = window.__levi;
    const v = L.world.features.venues.find((v) => L.interiors.entry(v.id)?.lay.points.some((p) => p.kind === "coat"));
    return v ? { id: v.id, name: v.name, door: v.door, x: v.x, z: v.z } : null;
  });
  if (club && (await enter(club))) {
    await goPoint("coat");
    await P.keyboard.press("KeyE");
    const handed = await until(P, () => !!window.__levi.state.coat?.at, null, 3000);
    if (check(!!handed, `jacket handed in at ${club.name}`)) {
      await goPoint("exit");
      await P.keyboard.press("KeyE");
      await simWait(P, 1.2);
      const st1 = await S();
      check(!!st1.interior && said().some((t) => /still in the narikka/.test(t)), "first E at the exit: warned, still inside");
      await P.keyboard.press("KeyE");
      check(!!(await until(P, () => !window.__levi.state.interior, null, 3000)), "second E at the exit: out of the door");
    }
  } else check(false, "no venue with a coat check to enter");
  await leave();

  // ---------------------------------------------------------------- 7. hotel bed: E stands you up
  const hotel = await P.evaluate(() => {
    const L = window.__levi;
    const v = L.world.features.venues.find((v) => L.interiors.entry(v.id)?.lay.points.some((p) => p.kind === "bed"));
    return v ? { id: v.id, name: v.name, door: v.door, x: v.x, z: v.z } : null;
  });
  if (hotel && (await enter(hotel))) {
    await goPoint("bed");
    await P.keyboard.press("KeyE");
    const inBed = await until(P, () => (window.__levi.state.interior?.seat ?? -1) >= 0, null, 4000);
    // past the sleep fade
    const pr = (await promptIs("E\\W*\\/\\W*WASD\\W*: Stand up", 8000)) || (await prompt());
    check(!!inBed && /E\W*\/\W*WASD\W*: Stand up/.test(pr), `in bed: the prompt says E / WASD: Stand up (${JSON.stringify(pr)})`);
    await P.keyboard.press("KeyE");
    check(!!(await until(P, () => window.__levi.state.interior && window.__levi.state.interior.seat < 0, null, 3000)), "E gets you out of bed");
  } else check(false, "no interior with a bed to enter");
  await leave();

  // ---------------------------------------------------------------- 8. (bum) bum a cigarette
  await P.evaluate(() => {
    const s = window.__levi.state;
    s.time = Math.floor(s.time / 1440) * 1440 + 20 * 60;
    s.carry.cigs = 0;
    s.carry.smoke = null;
    s.carry.hand = null;
  });
  const barDoor = bar ?? (await venue('v.kind === "bar"'));
  await tp(barDoor.door[0] + 6, barDoor.door[1] + 6);
  await P.waitForTimeout(2500);
  // kids / the poliisi are never offered, never asked
  const never = await P.evaluate(() => {
    const B = window.__leviBum,
      L = window.__levi;
    const bad = L.npcs.bodies.filter((b) => b.kind === "kid" || b.role === "kid" || b.role === "police");
    return {
      n: bad.length,
      smokers: bad.filter((b) => B.smoker(b)).length,
      kidAsk: bad.filter((b) => b.kind === "kid" || b.role === "kid").some((b) => B.bumFrom(b, L.state, [])),
    };
  });
  check(never.smokers === 0 && !never.kidAsk, `kids / poliisi never smokers here, kids never asked (${JSON.stringify(never)})`);
  // (bum2) the trait over 300 people per excluded type: never; adults: some
  const trait = await P.evaluate(() => {
    const S = window.__leviSmoke,
      out = {};
    for (const [role, kind] of [
      ["police", "patrol"],
      ["patrol", "patrol"],
      ["bouncer", "bouncer"],
      ["kid", "kid"],
      ["bartender", "person"],
      ["liftop", "person"],
      ["instructor", "person"],
      ["local", "kid"],
      ["local", "person"],
      ["partier", "person"],
    ])
      out[role + "/" + kind] = Array.from({ length: 300 }, (_, i) => ({ role, kind, seed: i * 1.37 + 0.11, x: 0, z: 0 })).filter((b) => S.isSmoker(b)).length;
    const live = window.__levi.npcs.bodies.filter((b) => S.smokingPose(b, S.smokeClock.t) > 0 && S.isSmoker(b)).length;
    return { out, live };
  });
  const bad = Object.entries(trait.out).filter(([k, n]) => !/^(local|partier)\/person$/.test(k) && n > 0);
  check(
    !bad.length && trait.out["local/person"] > 30 && trait.out["partier/person"] > trait.out["local/person"],
    `smoker trait: excluded types never, adults some (${JSON.stringify(trait.out)})`,
  );
  // walk up to a smoker: the prompt, E, an answer
  // a smoker (the fixed trait) standing near the bar is made to smoke right now with the debug hook
  // (__leviSmoke.force): who happens to be mid-cigarette follows a 5-10 min cycle per person, and a smoker found
  // between two cigarettes (or finishing one while we walk up) left no "Bum a cigarette" prompt
  let got = null;
  for (let tryN = 0; tryN < 6 && !got; tryN++) {
    const sm = await P.evaluate(() => {
      const B = window.__leviBum,
        L = window.__levi,
        p = L.state.player;
      const tried = (window.__sfTried ??= new Set());
      const list = L.npcs.bodies
        .filter((b) => B.smoker(b) && b.role && !b.fight && b.role !== "game" && b.onTalk && !tried.has(b))
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      // prefer one with nobody else close to the spot in front of them: a bystander nearer to us there takes the
      // talk target (and so the bum prompt) instead
      const clear = (b) => {
        const sx = b.x - Math.sin(b.yaw),
          sz = b.z - Math.cos(b.yaw);
        return !L.npcs.bodies.some((o) => o !== b && o.role && Math.hypot(o.x - sx, o.z - sz) < 1.4);
      };
      const b = list.find(clear) ?? list[0];
      if (!b) return null;
      window.__sfBody = b;
      // the next try asks someone else
      tried.add(b);
      // cigarette in hand, between drags
      Object.assign(window.__leviSmoke.force, { b, u: 0, w: 5, flick: false });
      return { x: b.x, z: b.z, yaw: b.yaw, role: b.role };
    });
    if (!sm) {
      await tp(barDoor.door[0] - 8 + tryN * 3, barDoor.door[1] + 4);
      await P.waitForTimeout(2000);
      continue;
    }
    // stand 1 m in front of them, facing them
    const fx = -Math.sin(sm.yaw),
      fz = -Math.cos(sm.yaw);
    await tp(sm.x + fx * 1.0, sm.z + fz * 1.0, Math.atan2(fx, fz));
    await P.evaluate(() => {
      const b = window.__sfBody;
      b.onTalk?.(window.__levi.state.player.x, window.__levi.state.player.z);
    });
    const pr =
      (await until(
        P,
        () => {
          const t = (document.querySelector(".hud-prompt")?.innerText ?? "").replace(/\s+/g, " ");
          return /Bum a cigarette/.test(t) ? t : null;
        },
        null,
        3000,
      )) ?? (await prompt());
    if (!/Bum a cigarette/.test(pr)) {
      console.log(
        `  smoker try ${tryN + 1} (${sm.role}): no bum prompt (${JSON.stringify(pr)}; targets ${JSON.stringify(
          await P.evaluate(() => {
            const b = window.__sfBody,
              p = window.__levi.state.player;
            return { d: +Math.hypot(b.x - p.x, b.z - p.z).toFixed(2), inBodies: window.__levi.npcs.bodies.includes(b), t: window.__leviTargets?.() };
          }),
        )})`,
      );
      continue;
    }
    const seq0 = await P.evaluate(() => window.__levi.state.carry.bum?.seq ?? 0);
    await P.keyboard.press("KeyE");
    got = await until(
      P,
      (q) => {
        const b = window.__levi.state.carry.bum;
        return b && b.seq > q ? { ok: b.ok, line: b.line } : null;
      },
      seq0,
      3000,
    );
    check(!!got, `next to a smoker (${sm.role}) with no cigarettes: "Bum a cigarette" (${JSON.stringify(pr)}), E answers: ${JSON.stringify(got)}`);
  }
  if (!got) check(false, "found a smoker to bum from");
  else {
    const frag = got.line.replace(/["“”]/g, "").slice(0, 14);
    const sub = await until(
      P,
      (f) => [...document.querySelectorAll(".sub-line")].map((e) => e.textContent).find((t) => t.replace(/["“”]/g, "").includes(f)) ?? null,
      frag,
      3000,
    );
    check(!!sub, `the answer shows as the person's subtitle (${JSON.stringify(sub)})`);
    const again = await P.evaluate(() => {
      const L = window.__levi;
      L.state.carry.cigs = 0;
      L.state.carry.smoke = null;
      window.__leviBum.bumFrom(window.__sfBody, L.state, L.commands);
      return L.state.carry.bum.seq;
    });
    const r2 = await until(
      P,
      (q) => {
        const b = window.__levi.state.carry.bum;
        return b.seq > q ? { ok: b.ok, line: b.line } : null;
      },
      again,
      2000,
    );
    check(r2 && !r2.ok, `asking the same person again is refused (${JSON.stringify(r2)})`);
  }
  await P.evaluate(() => {
    window.__leviSmoke.force.b = null;
  });
  // an NPC asks you for one: E gives it
  const asked = await P.evaluate(() => {
    const L = window.__levi,
      c = L.state.carry;
    c.cigs = 3;
    c.smoke = { drags: 7, burn: 150 };
    c.hand = null;
    return window.__leviBum.npcAsksPlayer(L.state, true);
  });
  if (check(asked, "an NPC nearby asks you for a cigarette")) {
    // poll, not a fixed 400 ms
    const pr =
      (await until(
        P,
        () => {
          const t = (document.querySelector(".hud-prompt")?.innerText ?? "").replace(/\s+/g, " ");
          return /Give the .* a cigarette/.test(t) ? t : null;
        },
        null,
        3000,
      )) ?? (await prompt());
    check(/Give the .* a cigarette/.test(pr), `prompt: ${JSON.stringify(pr)}`);
    await P.keyboard.press("KeyE");
    check(!!(await until(P, () => window.__levi.state.carry.cigs === 2, null, 2000)), "E gives one away (3 → 2)");
  }
  checkNoErrors("sweepfix", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
