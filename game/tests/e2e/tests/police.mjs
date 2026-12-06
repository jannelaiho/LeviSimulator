// Police: start a brawl, get the heat up: the poliisi van arrives, officers get out and chase; then run away.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await boot(page);
// start a brawl: throw haymakers (each one runs to its end before the next)
let thrown = 0;
for (let i = 0; i < 4; i++) {
  // the heat is forced to 90 below: the swings only have to start the brawl
  await page.evaluate(() => window.__levi.commands.push({ type: "brawl", cmd: { a: "swing", kind: "haymaker" } }));
  if (await until(page, () => !!window.__levi.state.brawl?.swing, null, 1500)) thrown++;
  await until(page, () => !window.__levi.state.brawl?.swing, null, 5000);
}
check(thrown >= 2, `${thrown}/4 haymakers thrown`);
await page.evaluate(() => {
  const s = window.__levi.state;
  if (s.brawl) s.brawl.heat = 90;
});
const snap = () =>
  page.evaluate(() => {
    const s = window.__levi.state;
    return JSON.stringify({
      mode: s.player.mode,
      heat: Math.round(s.brawl?.heat ?? 0),
      coming: s.brawl?.policeComing,
      phase: s.wanted?.phase,
      putka: !!s.brawl?.putka,
      me: [Math.round(s.player.x), Math.round(s.player.z)],
      pol: (() => {
        const d = window.__levi.npcs.police.debug();
        return { vans: d.vans.map((v) => [Math.round(v.x), Math.round(v.z), v.state]), off: d.officers.map((o) => [Math.round(o.x), Math.round(o.z), o.mode]) };
      })(),
      toasts: [...document.querySelectorAll(".toasts *")].map((e) => e.textContent).slice(-2),
    });
  });
const coming = await until(page, () => window.__levi.state.brawl?.policeComing === true, null, 15000);
console.log(await snap());
check(!!coming, "police called (heat 90)");
// officers out of the van and chasing (the van has to drive up first: allow 45 s)
const chasing = await until(page, () => window.__levi.npcs.police.debug().officers.some((o) => o.mode === "chase"), null, 45000);
console.log(await snap());
check(!!chasing, "officers chasing");
for (let i = 0; i < 2; i++) {
  await page.waitForTimeout(1500);
  console.log(await snap());
}
await shot(page, "chase");
// run away
const at = () =>
  page.evaluate(() => {
    const p = window.__levi.state.player;
    return [p.x, p.z, p.mode];
  });
const p0 = await at();
const t0 = Date.now();
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
await page.waitForTimeout(3000);
await until(
  page,
  ([x, z]) => {
    const p = window.__levi.state.player;
    return Math.hypot(p.x - x, p.z - z) > 5 || p.mode !== "walk";
  },
  p0,
  5000,
); // a busy machine runs the sim slower
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
const p1 = await at();
console.log("after running", await snap());
const ran = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
// caught on the way = hauled off (mode / position change by the game): also fine, the chase worked
check(ran > 5 || p1[2] !== "walk", `ran away ${ran.toFixed(1)} m in ${((Date.now() - t0) / 1000).toFixed(1)} s (mode ${p1[2]})`);
await shot(page, "running");
checkNoErrors("police", page);
await finish(browser);
