// Street encounters, one player, offline (src/encounters): next to a passer-by outside a bar, an encounter shows its
// ask on the prompt line, E answers yes and the person replies, Hold E says no and changes no money, and walking
// away ends an ask nobody answered.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, watchErrors, checkNoErrors, boot, simWait, skipFlagOff } from "../lib.mjs";

const LABELS = {
  photo: "Take their photo",
  directions: "Point the way",
  coin: "Bet €5 on the coin",
  flask: "Take a sip",
  survey: "Answer the survey",
};

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const P = watchErrors(await ctx.newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(P, { query: "&lowgfx=1" });
  if (!(await P.evaluate(() => !!window.__levi.encounters))) await skipFlagOff(browser, "encounters");
  const tp = (x, z, yaw = 0) =>
    P.evaluate(
      (a) => {
        window.__levi.commands.push({ type: "teleport", ...a });
        window.__levi.rig.yaw = a.yaw;
      },
      { x, z, yaw },
    );
  const prompt = () => P.evaluate(() => (document.querySelector(".hud-prompt")?.innerText ?? "").replace(/\s+/g, " "));
  const bar = await P.evaluate(() => window.__levi.world.features.venues.find((v) => v.kind === "bar"));
  await tp(bar.door[0] + 6, bar.door[1] + 6);
  await until(P, (b) => Math.hypot(window.__levi.state.player.x - b.door[0] - 6, window.__levi.state.player.z - b.door[1] - 6) < 2, bar, 5000);
  /** Wait until someone who can ask something is about near the player. */
  const crowd = () =>
    until(
      P,
      () => {
        const p = window.__levi.state.player;
        return window.__levi.npcs.bodies.some(
          (b) =>
            ["tourist", "local", "partier", "drunk", "snowshoer"].includes(b.role) &&
            b.kind === "person" &&
            b.holdTalk &&
            Math.hypot(b.x - p.x, b.z - p.z) < 40,
        );
      },
      null,
      8000,
    );
  await crowd();
  check(await P.evaluate(() => window.__levi.encounters.eligible(window.__levi.state)), "outside a village bar on foot counts as the village");

  /** Stand in front of someone who can ask something and start an encounter with them. */
  async function meet(tag) {
    for (let n = 0; n < 8; n++) {
      const who = await P.evaluate(() => {
        const L = window.__levi,
          p = L.state.player;
        const tried = (window.__encTried ??= new Set());
        const b = L.npcs.bodies
          .filter(
            (b) => ["tourist", "local", "partier", "drunk", "snowshoer"].includes(b.role) && b.kind === "person" && !b.fight && b.holdTalk && !tried.has(b),
          )
          .sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z))[0];
        if (!b) return null;
        tried.add(b);
        window.__encBody = b;
        b.onTalk?.(p.x, p.z);
        return { x: b.x, z: b.z, yaw: b.yaw, role: b.role };
      });
      if (!who) {
        await tp(bar.door[0] - 8 + n * 3, bar.door[1] + 4);
        await crowd();
        continue;
      }
      const fx = -Math.sin(who.yaw),
        fz = -Math.cos(who.yaw);
      await tp(who.x + fx * 1.2, who.z + fz * 1.2, Math.atan2(fx, fz));
      await until(P, (w) => Math.hypot(window.__levi.state.player.x - w.x, window.__levi.state.player.z - w.z) < 3, who, 5000);
      await simWait(P, 0.3);
      // whoever force() picks is fine: the nearest suitable person may be someone beside the one walked up to
      const kind = await P.evaluate(() => {
        const E = window.__levi.encounters;
        E.cur = null;
        return E.force(window.__levi.state) ? E.cur.kind : null;
      });
      if (!kind) {
        console.log(`  ${tag} try ${n + 1} (${who.role}): nobody near to ask`);
        continue;
      }
      const label = LABELS[kind];
      const shown = await until(P, (l) => (document.querySelector(".hud-prompt")?.innerText ?? "").replace(/\s+/g, " ").includes(l), label, 4000);
      if (!shown) {
        console.log(`  ${tag} try ${n + 1} (${who.role}, ${kind}): prompt was ${JSON.stringify(await prompt())}`);
        await P.evaluate(() => (window.__levi.encounters.cur = null));
        continue;
      }
      return { kind, label, role: who.role };
    }
    return null;
  }

  const seq = () => P.evaluate(() => window.__levi.state.encounters?.seq ?? 0);
  const yes = await meet("yes");
  check(!!yes, `a passer-by asks and the prompt line offers the answer (${JSON.stringify(yes)})`);
  if (yes) {
    const s0 = await seq();
    const fun0 = await P.evaluate(() => window.__levi.state.stats.fun);
    // down and up in one task: on software WebGL a frame can outlast the hold time between two separate key events
    await P.evaluate(() => {
      for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { code: "KeyE", key: "e" }));
    });
    const got = await until(
      P,
      (q) => ((window.__levi.state.encounters?.seq ?? 0) > q ? { line: window.__levi.state.encounters.line, fun: window.__levi.state.stats.fun } : null),
      s0,
      4000,
    );
    check(!!got && got.fun > fun0, `E says yes to "${yes.label}" (fun ${fun0} → ${got?.fun}) and they answer: ${JSON.stringify(got?.line)}`);
    check(await P.evaluate(() => window.__levi.encounters.cur === null), "the ask is over once answered");
  }

  const no = await meet("no");
  if (no) {
    const before = await P.evaluate(() => ({
      seq: window.__levi.state.encounters?.seq ?? 0,
      money: window.__levi.state.stats.money,
      fun: window.__levi.state.stats.fun,
    }));
    await P.keyboard.down("KeyE");
    await P.waitForTimeout(700);
    await P.keyboard.up("KeyE");
    const after = await until(
      P,
      (q) =>
        (window.__levi.state.encounters?.seq ?? 0) > q.seq
          ? { money: window.__levi.state.stats.money, fun: window.__levi.state.stats.fun, line: window.__levi.state.encounters.line }
          : null,
      before,
      4000,
    );
    check(
      !!after && after.money === before.money && after.fun === before.fun,
      `Hold E says no to "${no.label}": a reply, and no money or fun changes (${JSON.stringify(before)} → ${JSON.stringify(after)})`,
    );
  } else check(false, "found a second passer-by to say no to");

  const walk = await meet("walk away");
  if (walk) {
    await tp(bar.door[0] + 40, bar.door[1] + 40);
    check(!!(await until(P, () => window.__levi.encounters.cur === null, null, 6000)), "walking away ends an unanswered ask");
  } else check(false, "found a third passer-by to walk away from");
  checkNoErrors("encounters", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
