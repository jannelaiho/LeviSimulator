// e2e: social low
// covers: game/src/social/
// covers: game/src/npc/talk.ts
// covers: game/src/ui/subtitles.ts
// covers: game/src/player/carry.ts
// covers: game/src/sim/carry.ts
// covers: game/src/player/actions.ts
// covers: game/src/ui/choiceWheel.ts
// covers: game/src/ui/choiceLayout.ts
// NPC invites (forced yes / no), a companion follows and leaves, Hold E opens the NPC menu, giving a drink
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, untilNode, shot, watchErrors, checkNoErrors, boot, sleep, simWait } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  async function player() {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = watchErrors(await ctx.newPage());
    return boot(page, { online: true });
  }
  const [A, B] = await Promise.all([player(), player()]);
  check(!!(await A.evaluate(() => !!window.__leviSocial)), "social extras installed");

  const pickPed = () =>
    A.evaluate(() => {
      const L = window.__levi,
        peds = L.npcs.peds,
        p = L.state.player;
      const list = peds.peds.filter(
        (q) =>
          q.active &&
          !q.soc &&
          !q.conga &&
          !q.guide &&
          !q.fight &&
          !q.st &&
          !q.leader &&
          !(q.friends && q.friends.length > 1) &&
          q.kind === "person" &&
          q.role !== "kid",
      );
      list.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      const q = list[0];
      if (!q) return null;
      window.__socPed = q;
      return { role: q.role, d: Math.hypot(q.x - p.x, q.z - p.z) };
    });
  const ped = await (async () => {
    for (let i = 0; i < 40; i++) {
      const r = await pickPed();
      if (r) return r;
      await sleep(500);
    }
    return null;
  })();
  check(!!ped, `a lone walker to invite: ${JSON.stringify(ped)}`);
  if (ped) {
    // within earshot (a refusal from further away makes no bubble) and on screen (one behind the camera is hidden),
    // but far enough to walk up
    const near0 = await A.evaluate(() => {
      const q = window.__socPed,
        p = window.__levi.state.player,
        d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d <= 8) return { x: p.x, z: p.z };
      const t = { x: q.x + ((p.x - q.x) * 6) / d, z: q.z + ((p.z - q.z) * 6) / d };
      window.__levi.commands.push({ type: "teleport", ...t });
      return t;
    });
    await until(
      A,
      (t) => {
        const p = window.__levi.state.player;
        return Math.hypot(p.x - t.x, p.z - t.z) < 0.5;
      },
      near0,
      10000,
    );
    await A.evaluate(() => {
      const q = window.__socPed,
        p = window.__levi.state.player;
      p.yaw = window.__levi.rig.yaw = Math.atan2(-(q.x - p.x), -(q.z - p.z));
      p.vx = p.vz = 0;
    });
    await simWait(A, 1);
    const no = await A.evaluate(() => {
      const S = window.__leviSocial.npc;
      S.force = 0.999;
      const r = S.invite(window.__levi.state, window.__socPed, "drink");
      S.force = null;
      return { r, n: S.followers.length, line: S.log.at(-1) };
    });
    check(!no.r && no.n === 0, `forced refusal: no follower ("${no.line}")`);
    const bubble = await until(
      A,
      (line) => {
        const el = [...document.querySelectorAll(".chat-bubble")].find((b) => b.textContent?.endsWith(line));
        if (!el) return null;
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).display !== "none";
      },
      no.line,
      5000,
    );
    check(!!bubble, `the NPC refusal appears in an on-screen speech bubble ("${no.line}")`);
    const yes = await A.evaluate(() => {
      const S = window.__leviSocial.npc,
        L = window.__levi;
      S.force = 0;
      const r = S.invite(L.state, window.__socPed, "drink");
      S.force = null;
      return { r, n: S.followers.length, line: S.log.at(-1) };
    });
    check(yes.r && yes.n === 1, `forced accept: 1 follower ("${yes.line}")`);
    const near = await until(
      A,
      () => {
        const q = window.__socPed,
          p = window.__levi.state.player;
        return Math.hypot(q.x - p.x, q.z - p.z) < 3.5;
      },
      null,
      30000,
    );
    check(!!near, "the companion walks up to A");
    const p0 = await A.evaluate(() => {
      const p = window.__levi.state.player;
      window.__levi.commands.push({ type: "teleport", x: p.x + 8, z: p.z });
      return { x: p.x + 8, z: p.z };
    });
    await until(
      A,
      (t) => {
        const p = window.__levi.state.player;
        return Math.hypot(p.x - t.x, p.z - t.z) < 0.5;
      },
      p0,
      10000,
    );
    const follows = await until(
      A,
      () => {
        const q = window.__socPed,
          p = window.__levi.state.player;
        return Math.hypot(q.x - p.x, q.z - p.z) < 2.4 && q.soc && q.soc.spd === 0;
      },
      null,
      30000,
    );
    check(!!follows, "the companion follows A 8 m along");
    await A.evaluate(() => {
      const q = window.__socPed,
        p = window.__levi.state.player;
      p.yaw = Math.atan2(-(q.x - p.x), -(q.z - p.z));
      p.vx = p.vz = 0;
    });
    await A.waitForTimeout(600);
    await A.evaluate(() => {
      const q = window.__socPed,
        p = window.__levi.state.player;
      p.yaw = Math.atan2(-(q.x - p.x), -(q.z - p.z));
    });
    await A.waitForTimeout(400);
    // the hold is timed per frame: keep E down until the wheel opens, however few frames the machine draws
    await A.keyboard.down("KeyE");
    const menu = await until(A, () => window.__levi.choice.info.open && window.__levi.choice.info.labels.some((l) => /See you later/.test(l)), null, 4000);
    await A.keyboard.up("KeyE");
    check(!!menu, 'Hold E on the companion opens the choice wheel ("See you later" on it)');
    await shot(A, "npc-menu");
    await A.keyboard.press("Escape");
    check(!!(await until(A, () => !window.__levi.choice.info.open, null, 2000)), "Esc closes it");
    const give = await A.evaluate(() => {
      const L = window.__levi,
        S = window.__leviSocial.npc;
      L.state.carry ??= {
        hand: null,
        smoke: null,
        cigs: 0,
        ground: [],
        nextId: 1,
        sipT: 0,
        dragT: 0,
        sipSeq: 0,
        dragSeq: 0,
        lightSeq: 0,
        litSeq: 0,
        coughSeq: 0,
        spillSeq: 0,
        fly: null,
        spillCd: 0,
        emptyT: 0,
      };
      L.state.carry.hand = { item: "beer", sips: 4, total: 5 };
      const ok = S.giveDrink(L.state, window.__socPed);
      return { ok, hand: L.state.carry.hand, line: S.log.at(-1) };
    });
    check(give.ok && !give.hand, `gave the beer to the NPC ("${give.line}")`);
    const left = await A.evaluate(() => {
      const S = window.__leviSocial.npc;
      S.expireAll();
      return true;
    });
    const gone = await until(A, () => window.__leviSocial.npc.followers.length === 0 && !window.__socPed.soc, null, 5000);
    check(left && !!gone, `the companion makes an excuse and leaves (${JSON.stringify(await A.evaluate(() => window.__leviSocial.npc.log.at(-1)))})`);
  }

  const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
  check(seen[0] && seen[1], "A and B see each other");
  const sp = await A.evaluate(() => {
    const s = window.__levi.state.player;
    return { x: s.x, z: s.z };
  });
  await A.evaluate(({ x, z }) => window.__levi.commands.push({ type: "teleport", x, z }), sp);
  await B.evaluate(({ x, z }) => window.__levi.commands.push({ type: "teleport", x, z: z - 1.2 }), sp);
  await until(
    A,
    ({ x, z }) => {
      const r = [...window.__leviNet.remotes.map.values()][0];
      return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - (z - 1.2)) < 0.4;
    },
    sp,
    15000,
  );
  await A.evaluate(() => {
    const s = window.__levi.state;
    s.player.yaw = 0;
    s.player.vx = s.player.vz = 0;
    s.carry.hand = { item: "beer", sips: 3, total: 5 };
  });
  await B.evaluate(() => {
    const s = window.__levi.state;
    if (s.carry) s.carry.hand = null;
  });
  const bId = await B.evaluate(() => window.__leviNet.selfId);
  const label = await A.evaluate(() => window.__leviSocial.players.nearest(window.__levi.state)?.nick ?? null);
  check(!!label, `A faces B within reach (${label})`);
  const offered = await A.evaluate((id) => window.__leviSocial.players.give.offer(id, "B", { kind: "drink", item: "beer", n: 1, sips: 3, total: 5 }), bId);
  check(offered, "A holds out the beer");
  const prompt = await until(B, () => window.__leviSocial.players.give.pendingLabel(), null, 8000);
  check(!!prompt, `B gets the prompt: ${prompt}`);
  await B.waitForTimeout(700);
  await B.keyboard.press("KeyE");
  await B.keyboard.press("KeyE");
  const moved = await untilNode(async () => {
    const a = await A.evaluate(() => window.__levi.state.carry?.hand ?? null);
    const b = await B.evaluate(() => window.__levi.state.carry?.hand ?? null);
    return !a && b ? { a, b } : null;
  }, 10000);
  check(!!moved && moved.b.item === "beer" && moved.b.sips === 3, `the beer moved to B: ${JSON.stringify(moved?.b)}`);
  await sleep(1500);
  const counts = await Promise.all([A.evaluate(() => window.__levi.state.gift), B.evaluate(() => window.__levi.state.gift)]);
  check(counts[0]?.given === 1 && counts[1]?.got === 1, `exactly once: A given ${counts[0]?.given}, B got ${counts[1]?.got}`);
  await Promise.all([shot(A, "give-A"), shot(B, "give-B")]);
  const m0 = await Promise.all([A.evaluate(() => window.__levi.state.stats.money), B.evaluate(() => window.__levi.state.stats.money)]);
  await A.waitForTimeout(3200);
  const off2 = await A.evaluate((id) => {
    window.__levi.state.stats.money = Math.max(50, window.__levi.state.stats.money);
    return window.__leviSocial.players.give.offer(id, "B", { kind: "eur", n: 10 });
  }, bId);
  const mA = await A.evaluate(() => window.__levi.state.stats.money);
  check(off2, "A offers €10");
  const lapsed = await until(A, () => !window.__leviSocial.players.give.out, null, 15000);
  const m1 = await Promise.all([A.evaluate(() => window.__levi.state.stats.money), B.evaluate(() => window.__levi.state.stats.money)]);
  check(!!lapsed && m1[0] === mA && m1[1] === m0[1], `ignored offer lapsed, money unchanged (A €${m1[0]}, B €${m1[1]})`);

  const bribe = (o) =>
    A.evaluate((o) => {
      const s = window.__levi.state;
      s.stats.money = 300;
      s.wanted = Object.assign(s.wanted ?? {}, { reason: o.reason, level: 2, phase: "chase", talk: true });
      window.__levi.commands.push({ type: "crime", cmd: { a: "police", choice: "bribe", amount: o.amount, officer: NaN, tired: o.tired } });
      return true;
    }, o).then(() =>
      until(
        A,
        (n) =>
          (window.__levi.state.bribes?.n ?? 0) >= n && {
            ...window.__levi.state.bribes,
            money: window.__levi.state.stats.money,
            brawl: !!window.__levi.state.brawl?.putka || !!window.__levi.state.wanted?.bust,
          },
        o.n,
        5000,
      ),
    );
  const r1 = await bribe({ reason: "a bar fight", amount: 50, n: 1 });
  check(
    r1?.last === "refused" && r1.fine >= 140 && r1.fine <= 180 && r1.money === 300 - r1.fine,
    `€50 bribe refused: fine €${r1?.fine} (usual €40–80 + €50 charge + €50), money €${r1?.money}`,
  );
  const r2 = await bribe({ reason: "Firing a gun in the village", amount: 20, n: 2 });
  check(r2?.last === "arrest", `bribe after shots fired: ${r2?.last}`);
  await A.waitForTimeout(500);
  checkNoErrors("social A", A);
  checkNoErrors("social B", B);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
