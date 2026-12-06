// (sled) Shared setup of the sledhill-* parts (was one script, tests/sledhill.mjs): one player offline on the sled
// hill (SKIP without SLEDHILL_ENABLED), the hill frame, ride helpers; and the online pair for sledhill-mp.
import { chromium } from "playwright";
import { GPU_ARGS, check, skipFlagOff, until, watchErrors, boot, simWait } from "../lib.mjs";

// hill frame (src/sledhill/site.ts): s down the hill from the top centre, u across (+ east)
const HILL = () => {
  const T = { x: -876, z: -1345 },
    dl = Math.hypot(3, -93),
    D = { x: 3 / dl, z: -93 / dl },
    R = { x: -D.z, z: D.x };
  window.__hill = (s, u) => ({ x: T.x + D.x * s + R.x * u, z: T.z + D.z * s + R.z * u });
  window.__YD = Math.atan2(-D.x, -D.z);
};
export { HILL };

/**
 * Offline player at noon, sober. `empty`: the measured runs need an empty hill (no NPC sledders; people in the
 * run-out get run over). Without it the hill fills up as soon as the player is on it.
 */
export async function openSled({ empty = true } = {}) {
  const browser = await chromium.launch({ args: GPU_ARGS });
  const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
  await page.routeWebSocket(/.*/, (ws) => ws.close()); // offline
  await boot(page);
  const ev = (fn, a) => page.evaluate(fn, a);
  if (!(await ev(() => !!window.__levi.sled))) await skipFlagOff(browser, "sledhill");
  await ev(HILL);
  const sd = () =>
    ev(() => {
      const L = window.__levi,
        p = L.state.player;
      return { mode: p.mode, speed: p.speed, ...L.sled.debug() };
    });
  const tp = (s, u) =>
    ev(
      ([s, u]) => {
        const p = window.__hill(s, u);
        window.__levi.commands.push({ type: "teleport", x: p.x, z: p.z });
      },
      [s, u],
    );
  const pushOff = async () => {
    await page.keyboard.down("KeyW");
    await simWait(page, 0.35);
    await page.keyboard.up("KeyW");
  };
  /** the debug time scale (__levi.timeScale): a run down the hill plays out at 4 x, step for step as at real time */
  const fast = (k) => ev((k) => window.__levi.timeScale(k), k);
  const rideOut = async () => {
    await fast(4);
    const ok = await until(page, () => !window.__levi.sled.riding, null, 12000);
    await fast(1);
    if (!ok) console.log("still riding:", JSON.stringify(await sd()));
    return ok;
  };
  await ev(() => {
    const s = window.__levi.state;
    s.time = 12 * 60;
    s.stats.intox = 0;
  });
  const emptyHill = (on) =>
    ev((on) => {
      const n = window.__levi.sled.npc;
      window.__maxN ??= n.maxN;
      n.maxN = on ? window.__maxN : 0;
      if (!on) {
        for (const s of n.list) if (s.st !== "passenger") s.on = false;
        n.loose.length = 0;
      }
    }, on);
  const upright = () => until(page, () => window.__levi.state.player.mode === "walk" || window.__levi.state.player.mode === "ski", null, 15000);
  if (empty) await emptyHill(false);
  return { browser, page, ev, sd, tp, pushOff, rideOut, emptyHill, upright, fast };
}

/** Two players online (sledhill-mp), each with the hill frame. */
export async function openSledPair() {
  const browser = await chromium.launch({ args: GPU_ARGS });
  async function player() {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    const p = watchErrors(await ctx.newPage());
    await boot(p, { online: true });
    await p.evaluate(HILL);
    return p;
  }
  const [A, B] = await Promise.all([player(), player()]);
  if (!(await A.evaluate(() => !!window.__levi.sled))) await skipFlagOff(browser, "sledhill");
  return { browser, A, B };
}
void check;
