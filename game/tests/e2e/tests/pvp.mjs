// PvP brawl: A stands behind B and throws haymakers: B gets hit (toast, dignity, knocked down), A sees B go
// down. The swing is retried (max 8) until one lands.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  return boot(page, { online: true });
}
const [A, B] = await Promise.all([player(), player()]);
// both see each other
const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
check(seen[0] && seen[1], "A and B see each other in the room");
// place A at x0,z0 facing -z (yaw 0 => forward (0,-1)); B 1.2 m in front
const sp = await A.evaluate(() => { const s = window.__levi.state.player; return { x: s.x, z: s.z }; });
await A.evaluate(({ x, z }) => { window.__levi.commands.push({ type: "teleport", x, z }); }, sp);
await B.evaluate(({ x, z }) => { window.__levi.commands.push({ type: "teleport", x, z: z - 1.2 }); }, sp);
// wait until A's picture of B (the interpolated remote) has arrived at B's spot and is standing still
const placed = await until(A, ({ x, z }) => {
  const r = [...window.__leviNet.remotes.map.values()][0], p = window.__levi.state.player;
  return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - (z - 1.2)) < 0.35 && Math.hypot(p.x - x, p.z - z) < 0.35;
}, sp, 15000);
check(!!placed, "B is 1.2 m in front of A (as A sees it)");
const face = () => A.evaluate(() => { const p = window.__levi.state.player; p.yaw = 0; p.vx = p.vz = 0; });
const bInfo = () => B.evaluate(() => { const s = window.__levi.state; return { energy: +s.stats.energy.toFixed(1), dignity: s.brawl?.dignity, down: +(s.brawl?.downT ?? 0).toFixed(2), toasts: [...document.querySelectorAll(".toasts *")].map((e) => e.textContent).slice(-3) }; });
console.log("B before", await bInfo());
// B's side of a landed hit: dignity drops / knocked down
const isHit = () => { const b = window.__levi.state.brawl; return !!b && (b.dignity < 100 || b.downT > 0); };
// swing flag on the wire: sample B's view of A while the swing runs (2-bit code in bits 13-14: 2 = haymaker)
const swings = [];
let hit = false, n = 0;
for (; n < 8 && !hit; n++) {
  await face();
  const flagP = until(B, () => { const r = [...window.__leviNet.remotes.map.values()][0]; const f = ((r?.cur?.flags ?? 0) & 24576) >> 13; return f || 0; }, null, 1500);
  await A.evaluate(() => { const p = window.__levi.state.player; p.yaw = 0; p.vx = p.vz = 0; window.__levi.commands.push({ type: "brawl", cmd: { a: "swing", kind: "haymaker" } }); });
  await until(A, () => !!window.__levi.state.brawl?.swing, null, 1500);
  await until(A, () => !window.__levi.state.brawl?.swing, null, 5000); // the swing ran to its end
  swings.push((await flagP) ?? 0);
  hit = !!(await until(B, isHit, null, 1500)); // the hit travels A → server → B
}
console.log("B saw A's swing code during swings", swings);
check(swings.some((f) => f === 2), `B saw A's haymaker on the wire (swing codes ${JSON.stringify(swings)})`);
const bAfter = await bInfo();
console.log("B after", bAfter);
check(hit, `haymaker landed on B after ${n} swing(s): dignity ${bAfter.dignity}, down ${bAfter.down}`);
// (the toast is drawn by the next HUD frame, which can be a while at a few frames a second: poll for it)
const toast = bAfter.toasts.some((t) => /haymaker/i.test(t)) || !!(await until(B, () => [...document.querySelectorAll(".toasts *")].some((e) => /haymaker/i.test(e.textContent)), null, 5000));
check(toast, "B got the 'haymakered you' toast");
// A's view: B's knocked-down bit (32768)
const downSeen = await until(A, () => { const r = [...window.__leviNet.remotes.map.values()][0]; return ((r?.cur?.flags ?? 0) & 32768) !== 0; }, null, 3000);
const aSees = await A.evaluate(() => { const r = [...window.__leviNet.remotes.map.values()][0]; return { flags: r?.cur?.flags, downBit: !!((r?.cur?.flags ?? 0) & 32768) }; });
const heat = await A.evaluate(() => window.__levi.state.brawl?.heat);
console.log("A sees B", aSees, "A heat", heat);
check(!!downSeen, "A sees B knocked down");
check(heat > 0, `A's heat went up (${(heat ?? 0).toFixed(1)})`);
await Promise.all([shot(B, "B"), shot(A, "A")]);
checkNoErrors("A", A); checkNoErrors("B", B);
await finish(browser);
