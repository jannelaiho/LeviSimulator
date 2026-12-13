// e2e: sanity low
// covers: game/src/ui/hud.ts
// covers: game/src/sim/physics.ts
// covers: game/src/sim/skiHire.ts
// covers: game/src/sim/board.ts
// covers: game/src/player/skiHire.ts
// covers: game/src/player/skiHire.feature.ts
// covers: game/src/drive/
// covers: game/src/sim/carPhysics.ts
// covers: game/src/world/roads.ts
// covers: game/src/world/roadDeck.ts
// covers: tools/run-e2e.sh
// covers: tools/e2e-runner-lock.sh
// covers: tools/ensure-game-deps.sh
// Sanity round: minimal HUD (clock is time only, the money plate always shows and rings on a change), skis are inventory,
import { chromium } from "playwright";
import { GPU_ARGS, SLOW, check, finish, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page, { seed: true });
const drained = () => until(page, () => window.__levi.commands.length === 0, null, 5000);

const clock = await page.evaluate(() => document.querySelector(".hud-clock").textContent);
check(/^\d\d:\d\d$/.test(clock), `clock is time only ("${clock}")`);
check(!!(await until(page, () => document.querySelector(".hud-tr").classList.contains("idle"), null, 15000)), "money plate settles after a few seconds");
check(await page.evaluate(() => getComputedStyle(document.querySelector(".hud-tr")).opacity === "1"), "money plate stays visible when settled");
await page.evaluate(() => {
  window.__levi.state.stats.money -= 5;
});
check(!!(await until(page, () => !document.querySelector(".hud-tr").classList.contains("idle"), null, 5000)), "money plate rings when the amount changes");

await page.evaluate(() => {
  const L = window.__levi;
  L.state.stats.hasSkis = true;
  L.commands.push({ type: "carry", cmd: { a: "drop", put: true } });
});
await drained();
await page.waitForTimeout(300);
const inv = await page.evaluate(() => ({
  has: window.__levi.state.stats.hasSkis,
  ground: (window.__levi.state.carry?.ground ?? []).filter((g) => g.kind === "skis").length,
}));
check(inv.has && inv.ground === 0, `hold Q keeps own skis (hasSkis ${inv.has}, on the ground ${inv.ground})`);

const start = await page.evaluate(() => {
  const L = window.__levi;
  const pi = L.world.features.pistes.filter((p) => p.points.length > 20)[0];
  const pt = pi.points[3],
    nx = pi.points[6];
  L.commands.push({ type: "teleport", x: pt[0], z: pt[1], yaw: Math.atan2(-(nx[0] - pt[0]), -(nx[1] - pt[1])) });
  return { x: pt[0], z: pt[1] };
});
await until(
  page,
  ({ x, z }) => {
    const p = window.__levi.state.player;
    return Math.hypot(p.x - x, p.z - z) < 3;
  },
  start,
  5000,
);
await page.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
check(!!(await until(page, () => window.__levi.state.player.mode === "ski", null, 5000)), "skis on at the top of the piste");
const kmh = () => page.evaluate(() => window.__levi.state.player.speed * 3.6);
await page.keyboard.down("KeyW");
const skied = () =>
  page.evaluate((s) => {
    const p = window.__levi.state.player;
    return Math.hypot(p.x - s.x, p.z - s.z);
  }, start);
let top = 0;
for (let i = 0; i < 60 * SLOW && (i < 10 || top <= 15 || (await skied()) <= 10); i++) {
  await page.waitForTimeout(500);
  if (i === 5) await page.keyboard.down("KeyD");
  if (i === 7) await page.keyboard.up("KeyD");
  top = Math.max(top, await kmh());
}
await page.keyboard.up("KeyW");
const sk = await page.evaluate((s) => {
  const p = window.__levi.state.player;
  return { mode: p.mode, y: p.y, moved: Math.hypot(p.x - s.x, p.z - s.z) };
}, start);
check(top > 15 && Number.isFinite(sk.y) && sk.moved > 10, `skied downhill ${sk.moved.toFixed(0)} m, top ${top.toFixed(0)} km/h, mode ${sk.mode}`);
await shot(page, "ski");

await page.evaluate(() => {
  const L = window.__levi;
  if (L.state.player.mode === "ski") L.commands.push({ type: "toggleSkis" });
});
await until(page, () => window.__levi.state.player.mode !== "ski", null, 5000);
await page.evaluate(() => {
  const L = window.__levi;
  const c = L.drive.takeables().filter((t) => t.kind === "car")[0];
  L.commands.push({ type: "teleport", x: c.x + 2, z: c.z });
  L.commands.push({ type: "drive", cmd: { a: "enterProp", propId: c.id, kind: "car", x: c.x, z: c.z, yaw: c.yaw + Math.PI, color: c.color } });
});
const inCar = await until(page, () => window.__levi.state.player.mode === "drive", null, 8000);
const controlGuide = await page.evaluate(() => {
  const el = document.querySelector(".drv-controls");
  return {
    visible: !!el && getComputedStyle(el).display !== "none",
    keys: [...(el?.querySelectorAll("kbd") ?? [])].map((key) => key.textContent),
  };
});
check(
  controlGuide.visible && ["W/S", "A/D", "Space", "Q", "E", "K", "V"].every((key) => controlGuide.keys.includes(key)),
  `desktop driving guide shows available car controls (${controlGuide.keys.join(", ")})`,
);
const redundantPromptHidden = await until(
  page,
  () => {
    const prompt = window.__leviPromptAll?.();
    return typeof prompt === "string" && !/(Get out|Horn|max wipers)/.test(prompt);
  },
  true,
  5000,
);
check(redundantPromptHidden, "desktop driving prompt omits controls already shown in the side guide");
const vkmh = () =>
  page.evaluate(() => {
    const d = window.__levi.state.drive;
    const v = d.vehicles.find((q) => q.id === d.current);
    return v ? Math.abs(v.speed) * 3.6 : 0;
  });
await page.keyboard.down("KeyW");
let vtop = 0;
for (let i = 0; i < 60 * SLOW && (i < 8 || vtop <= 10); i++) {
  await page.waitForTimeout(500);
  if (i === 4) await page.keyboard.down("KeyA");
  if (i === 6) await page.keyboard.up("KeyA");
  vtop = Math.max(vtop, await vkmh());
}
await page.keyboard.up("KeyW");
const mode = await page.evaluate(() => window.__levi.state.player.mode);
check(!!inCar && mode === "drive" && vtop > 10, `drove a car, top ${vtop.toFixed(0)} km/h`);
await shot(page, "drive");
checkNoErrors("sanity", page, /Failed to load/);
await finish(browser);
