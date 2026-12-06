// (sled) sledhill, part 5 of 5, online: two players on tubes bump into each other (each sees the other's sled).
// (The parts of the old tests/sledhill.mjs: sledhill-run, sledhill-tube, sledhill-kids, sledhill-flow, sledhill-mp;
// shared setup in helpers/sledhill.mjs. Without SLEDHILL_ENABLED every part is skipped.)
import { check, finish, until, untilNode, shot, sleep } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openSledPair } from "../helpers/sledhill.mjs";
const { browser, A, B } = await openSledPair();
check((await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)))).every(Boolean), "A and B see each other");
// B sits on a tube in the run-out (still); A comes down the same lane on a tube and bounces off B
await B.evaluate(() => {
  const L = window.__levi;
  L.sled.start(1, 0);
  const r = L.sled.ride,
    p = L.state.player,
    a = window.__hill(100, -3.5);
  r.hold = false;
  p.x = r.sled.x = a.x;
  p.z = r.sled.z = a.z;
});
await A.evaluate(() => {
  const a = window.__hill(100, -3.5);
  window.__levi.commands.push({ type: "teleport", x: a.x, z: a.z - 20 });
});
check(
  await until(
    A,
    () => {
      const r = [...window.__leviNet.remotes.map.values()][0];
      return !!r?.cur && r.cur.mode === "ski" && (r.cur.vcol & 0xf00000) === 0x600000;
    },
    null,
    15000,
  ),
  "A sees B sitting on a sled (ski mode, sled code)",
);
check(await until(A, () => window.__levi.sled.debug().remotes >= 1, null, 5000), "A draws B's sled");
await A.evaluate(() => {
  const L = window.__levi;
  L.sled.start(1, 0);
  const r = L.sled.ride,
    p = L.state.player,
    a = window.__hill(86, -3.5),
    b = window.__hill(87, -3.5);
  r.hold = false;
  p.x = r.sled.x = a.x;
  p.z = r.sled.z = a.z;
  p.vx = r.sled.vx = (b.x - a.x) * 8;
  p.vz = r.sled.vz = (b.z - a.z) * 8;
});
const bumped = await until(A, () => window.__levi.sled.stats.remoteBounces > 0 || window.__levi.state.player.mode === "crashed", null, 15000);
const ab = await A.evaluate(() => ({ b: window.__levi.sled.stats.remoteBounces, mode: window.__levi.state.player.mode }));
check(bumped, `A's tube runs into B's tube: bounce (${ab.b}) or pile-up (${ab.mode})`);
await shot(A, "mp_tubes");
// B's side: hit by A (bounced on B's own client, or both crashed through HIT_SKI)
const bSide = await until(
  B,
  () =>
    window.__levi.sled.stats.remoteBounces > 0 ||
    window.__levi.state.player.mode === "crashed" ||
    Math.hypot(window.__levi.state.player.vx, window.__levi.state.player.vz) > 0.5,
  null,
  8000,
);
const bStats = await B.evaluate(() => ({
  bounces: window.__levi.sled.stats.remoteBounces,
  relayed: window.__levi.sled.stats.bumpsIn,
  mode: window.__levi.state.player.mode,
}));
check(bSide, `B feels the bump too (${JSON.stringify(bStats)})`);
// The first bounce on either screen is reported to the other player (the one who hears it first does not report it
// back), so after a bounce at least one of them heard a report: without the relay this fails.
if (ab.b > 0 || bStats.bounces > 0) {
  const heard = () => Promise.all([A, B].map((P) => P.evaluate(() => window.__levi.sled.stats.bumpsHeard)));
  let h = [0, 0];
  await untilNode(async () => {
    h = await heard();
    return h[0] + h[1] > 0;
  }, 3000);
  check(h[0] + h[1] > 0, `the bounce was reported over the relay (heard by A ${h[0]}, by B ${h[1]})`);
} else console.log("(no bounce, a pile-up: the relay is not checked)");
errorsOk("A", A, true);
errorsOk("B", B, true);
await finish(browser);
