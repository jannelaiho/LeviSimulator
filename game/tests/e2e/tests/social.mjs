// e2e: social low
// covers: game/src/social/
// covers: game/src/npc/talk.ts
// covers: game/src/ui/subtitles.ts
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, teleport, until, watchErrors, checkNoErrors, boot, sleep } from "../lib.mjs";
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
    const near0 = await A.evaluate(() => {
      const q = window.__socPed,
        p = window.__levi.state.player,
        d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d <= 8) return { x: p.x, z: p.z };
      return { x: q.x + ((p.x - q.x) * 6) / d, z: q.z + ((p.z - q.z) * 6) / d };
    });
    await teleport(A, near0, { timeout: 10000 });
    const no = await A.evaluate(() => {
      const S = window.__leviSocial.npc;
      S.force = 0.999;
      const r = S.invite(window.__levi.state, window.__socPed, "drink");
      S.force = null;
      return { r, n: S.followers.length, line: S.log.at(-1) };
    });
    check(!no.r && no.n === 0, `forced refusal: no follower ("${no.line}")`);
  }

  const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
  check(seen[0] && seen[1], "A and B see each other");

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
            brawl: !!window.__levi.state.wanted?.bust,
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
