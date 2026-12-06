// (ride) Riding a reindeer on a phone (iPhone 13 landscape profile, offline): the touch layout switches to "mount",
// the thumb stick walks (half a push) and trots (all the way: the rim no longer gallops), the GALLOP button gallops,
// the stick steers, back = whoa; ReindeerRide.setGait() holds a gait without the stick. Skipped without RIDE_ENABLED.
import { chromium, devices } from "playwright";
import { BASE, GPU_ARGS, check, finish, skipFlagOff, shot, startNew, waitTitle, skipIntro, watchErrors, checkNoErrors, until, simWait } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
const page = watchErrors(await ctx.newPage());
await page.routeWebSocket(/.*/, (ws) => ws.close()); // offline
await page.goto(`${BASE}/?debug&lowgfx=1&season=off&wx=calm`);
await waitTitle(page);
await startNew(page);
check(await skipIntro(page, { synthetic: true }), "character made, intro skipped, HUD up");
const ev = (fn, a) => page.evaluate(fn, a);
if (!(await ev(() => !!window.__levi.ride))) await skipFlagOff(browser, "ride");
await ev(() => {
  const s = window.__levi.state;
  s.time = 12 * 60;
  s.stats.intox = 0;
  window.__levi.ride.calm = true;
});
check(await until(page, () => window.__levi.npcs.rideDeer.deer.some((d) => d.active && d.scale >= 0.8 && !d.crash), null, 30000), "a grown reindeer is around");

// mount (the dice are ride.mjs's business), then out onto an open lake
const lake = await ev(() => {
  const L = window.__levi,
    ls = (L.world.features.lakes ?? []).filter((l) => l.outline?.length > 3);
  const area = (l) => {
    let a = 0;
    const o = l.outline;
    for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += (o[j][0] + o[i][0]) * (o[j][1] - o[i][1]);
    return Math.abs(a / 2);
  };
  const inside = (o, x, z) => {
    let c = false;
    for (let i = 0, j = o.length - 1; i < o.length; j = i++)
      if (o[i][1] > z !== o[j][1] > z && x < ((o[j][0] - o[i][0]) * (z - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) c = !c;
    return c;
  };
  const p = L.state.player;
  const c = ls
    .map((l) => {
      const o = l.outline;
      let x = 0,
        z = 0;
      for (const q of o) (x += q[0]), (z += q[1]);
      return { l, x: x / o.length, z: z / o.length, a: area(l) };
    })
    .filter(
      (c) =>
        c.a > 15000 &&
        [
          [0, 0],
          [70, 0],
          [-70, 0],
          [0, 70],
          [0, -70],
        ].every(([dx, dz]) => inside(c.l.outline, c.x + dx, c.z + dz)) &&
        Math.hypot(c.x - p.x, c.z - p.z) < 4000,
    )
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  const R = L.npcs.rideDeer,
    d = R.deer.find((d) => d.active && d.scale >= 0.8 && !d.crash);
  L.ride.mount(L.state, L.ride.find(d.x, d.z), false);
  const r = L.ride.ride;
  if (c && r) {
    r.x = p.x = r.px = c.x;
    r.z = p.z = r.pz = c.z;
    r.yaw = p.yaw = 0;
  }
  return !!c;
});
check(lake && (await ev(() => window.__levi.ride.mounted)), "mounted, on an open lake");
check(await until(page, () => document.querySelector(".tc")?.dataset.m === "mount", null, 3000), "the touch layout is the mount one");

// the thumb stick through CDP touches (left part of the screen = the floating stick; R = 46 px)
const cdp = await ctx.newCDPSession(page);
const vp = page.viewportSize();
const sx = Math.round(vp.width * 0.2),
  sy = Math.round(vp.height * 0.6);
const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const v = () => ev(() => window.__levi.ride.gaitState());
const hold = async (dx, dy, ms) => {
  await touch("touchStart", [[sx, sy]]);
  for (let k = 1; k <= 4; k++) await touch("touchMove", [[sx + (dx * k) / 4, sy + (dy * k) / 4]]);
  await simWait(page, ms / 1000);
};
const release = () => touch("touchEnd", []);

// the holds are in sim seconds, played at the debug time scale 4 (__levi.timeScale: the same steps, faster)
await ev(() => window.__levi.timeScale(4));
await hold(0, -0.38 * 46, 3500); // a little past the dead zone: a walk
let g = await v();
check(g.gait === "walk" && g.v > 1.2 && g.v < 2.2, `half a push forward: a walk (${g.v.toFixed(2)} m/s, ${g.gait})`);
await release();
await hold(0, -60, 4000); // all the way (past the rim): a trot, not a gallop
g = await v();
check(g.gait === "trot" && Math.abs(g.v - 4.5) < 0.4, `stick all the way: a trot, no gallop by accident (${g.v.toFixed(2)} m/s)`);
await shot(page, "touch-trot");
// the GALLOP button (touch layout "mount"), stick released
await release();
const gb = await ev(() => {
  const b = [...document.querySelectorAll(".tc .x3.mnt, .tc .mnt")].find((e) => /gallop/i.test(e.textContent) && e.offsetParent);
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
});
if (gb) {
  await touch("touchStart", [[gb.x, gb.y]]);
  await simWait(page, 5);
  g = await v();
  check(g.gait === "gallop" && g.v > 9, `GALLOP held: a gallop (${g.v.toFixed(2)} m/s)`);
  await shot(page, "touch-gallop");
  // steer while galloping: stick right with the button still held (second finger)
  const y0 = await ev(() => window.__levi.ride.ride.yaw);
  await touch("touchMove", [
    [gb.x, gb.y],
    [sx, sy],
  ]);
  for (let k = 1; k <= 4; k++)
    await touch("touchMove", [
      [gb.x, gb.y],
      [sx + (40 * k) / 4, sy],
    ]);
  await simWait(page, 1.5);
  const y1 = await ev(() => window.__levi.ride.ride.yaw);
  check(y1 < y0 - 0.4, `stick right turns right at the gallop (${(y0 - y1).toFixed(2)} rad in 1.5 s)`);
  await release();
} else check(false, "a GALLOP button in the mount layout");
await simWait(page, 0.3);
// stick back: whoa
await hold(0, 40, 3000);
g = await v();
check(Math.abs(g.v) < 1, `stick back: whoa (${g.v.toFixed(2)} m/s)`);
await release();
// the API for a gait control: setGait(n) holds a gait without the stick, null hands it back
await ev(() => window.__levi.ride.setGait(2));
await simWait(page, 3.5);
g = await v();
check(g.held === 2 && g.gait === "trot", `setGait(2): trots on its own (${g.v.toFixed(2)} m/s)`);
await ev(() => window.__levi.ride.setGait(null));
await simWait(page, 3.5);
g = await v();
check(g.held === null && g.v < 0.5, `setGait(null): back to the stick, stops (${g.v.toFixed(2)} m/s)`);

await ev(() => window.__levi.timeScale(1));
checkNoErrors("ride-touch", page);
await finish(browser);
