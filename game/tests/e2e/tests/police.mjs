// Police: stealing a car records the crime without an immediate response; serious heat still calls a van and pursuit.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await boot(page);
await page.evaluate(() => {
  const L = window.__levi;
  const c = L.drive.takeables().filter((t) => t.kind === "car")[0];
  L.commands.push({ type: "teleport", x: c.x + 2, z: c.z });
  L.commands.push({ type: "drive", cmd: { a: "enterProp", propId: c.id, kind: "car", x: c.x, z: c.z, yaw: c.yaw + Math.PI, color: c.color } });
});
const stolen = await until(page, () => window.__levi.state.player.mode === "drive", null, 8000);
const petty = await page.evaluate(() => {
  const s = window.__levi.state;
  const d = s.drive;
  const v = d.vehicles.find((q) => q.id === d.current);
  return {
    stolen: !!v?.stolen,
    driveHeat: d.heat,
    wantedHeat: s.brawl?.heat ?? 0,
    reason: s.wanted?.reason ?? "",
    phase: s.wanted?.phase ?? "none",
    police: !!d.police,
  };
});
console.log("after stealing a car", JSON.stringify(petty));
check(
  !!stolen && petty.stolen && petty.driveHeat > 0 && petty.wantedHeat > 0 && /theft/.test(petty.reason),
  `the theft remains consequential (${petty.driveHeat.toFixed(0)} drive / ${petty.wantedHeat.toFixed(1)} wanted heat)`,
);
check(petty.phase === "none" && !petty.police, "one petty theft does not immediately call a pursuit");
await page.evaluate(() => window.__levi.commands.push({ type: "drive", cmd: { a: "exit" } }));
await until(page, () => window.__levi.state.player.mode !== "drive", null, 5000);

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
