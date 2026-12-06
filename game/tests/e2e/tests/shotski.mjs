// Shot ski (full graphics): outdoors, order a shot ski and let go with Q; indoors at the bar, order from the
// menu, NPCs gather, the countdown starts. 13:00 comes from the debug world clock (online, state.time is locked
// to the shared clock). Screenshots are taken on sim phases, not on timers.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, shot, watchErrors, checkNoErrors, boot, sharedClock, worldTo } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await boot(page, { online: true });
await sharedClock(page);
const prompt = () => page.evaluate(() => document.querySelector(".hud-prompt")?.innerText);
const run = () =>
  page.evaluate(() => {
    const r = window.__levi.state.shotski?.run;
    return r ? { ph: r.phase, t: +r.t.toFixed(2), who: r.who } : null;
  });
await worldTo(page, 13 * 60);
await page.evaluate(() => {
  window.__levi.state.stats.money = 500;
});
await page.evaluate(() => {
  const L = window.__levi;
  const p = L.state.player;
  const yaw = p.yaw;
  const o = (1 - 1.5) * 0.55;
  L.commands.push({
    type: "shotski",
    cmd: { a: "order", slots: 4, me: 1, x: p.x - Math.cos(yaw) * o, z: p.z + Math.sin(yaw) * o, yaw, inside: "", mp: false },
  });
});
const hud = await until(
  page,
  () => (window.__levi.state.shotski?.run?.phase === "gather" && document.querySelector(".hud-shotski")?.innerText) || "",
  null,
  5000,
);
console.log("gather prompt:", await prompt(), "| hud:", hud);
check(/Shot ski/i.test(hud ?? "") && /Q/.test(hud ?? ""), `outdoors: shot ski ordered, HUD says "${hud}"`);
await page.keyboard.press("KeyQ");
const gone = await until(page, () => window.__levi.state.shotski.run === null, null, 5000);
const after = await page.evaluate(() => ({ run: window.__levi.state.shotski.run, money: window.__levi.state.stats.money }));
console.log("after Q:", JSON.stringify(after));
check(!!gone && after.money < 500, `Q lets go before the countdown (run over, € ${after.money} left of 500)`);
await page.waitForTimeout(1000);
await shot(page, "q_letgo");
// indoors at the bar
await page.evaluate(() => {
  const L = window.__levi;
  const v = L.world.features.venues.find((q) => q.id === "v0");
  L.commands.push({ type: "teleport", x: v.door[0] + 1.5, z: v.door[1] + 1.5 });
});
await until(
  page,
  () => {
    const L = window.__levi;
    const v = L.world.features.venues.find((q) => q.id === "v0");
    const p = L.state.player;
    return Math.hypot(p.x - v.door[0], p.z - v.door[1]) < 4;
  },
  null,
  5000,
);
await page.evaluate(() => window.__levi.interiors.requestEnter("v0"));
const inside = await until(
  page,
  () => {
    const s = window.__levi.state;
    return s.interior?.id === "v0" && s.player.mode === "inside";
  },
  null,
  15000,
);
check(!!inside, "walked into the bar (v0)");
await page.evaluate(() => {
  const L = window.__levi;
  const it = L.state.interior;
  const pt = L.interiors.layout(it.id).points.find((p) => p.kind === "bar");
  it.x = pt.x;
  it.z = pt.z;
});
// E at the counter opens the wheel (retry: E does nothing while the door fade is still running)
let menu = null;
for (let i = 0; i < 8 && !menu; i++) {
  await page.keyboard.press("KeyE");
  menu = await until(page, () => window.__levi.choice.info.open && window.__levi.choice.info.ids.length, null, 1000);
}
check(!!menu, `bar wheel open (${menu} slots)`);
// the shot ski is in the Party group: open the group, then choose it (number keys)
const party = await page.evaluate(() => window.__levi.choice.info.ids.indexOf("group:party"));
if (party >= 0) await page.keyboard.press(`Digit${party + 1}`);
await until(page, () => window.__levi.choice.info.ids.includes("shotski"), null, 2000);
const ski = await page.evaluate(() => window.__levi.choice.info.ids.indexOf("shotski"));
check(ski >= 0, `the shot ski is on the wheel (${JSON.stringify(await page.evaluate(() => window.__levi.choice.info.labels))})`);
await page.keyboard.press(ski === 9 ? "Digit0" : `Digit${ski + 1}`);
// gather: NPCs walk over; Q can still let go
const gather = await until(page, () => window.__levi.state.shotski?.run?.phase === "gather", null, 5000);
check(!!gather, "indoors: shot ski ordered from the menu (gathering)");
const pr = await until(
  page,
  () =>
    (window.__levi.state.shotski?.run?.phase === "gather" &&
      /shot ski/i.test(document.querySelector(".hud-prompt")?.innerText ?? "") &&
      document.querySelector(".hud-prompt").innerText) ||
    "",
  null,
  800,
);
await until(
  page,
  () => {
    const r = window.__levi.state.shotski?.run;
    return !r || r.phase !== "gather" || r.t >= 2.4;
  },
  null,
  8000,
);
await page.evaluate(() => {
  const L = window.__levi;
  L.rig.yaw = L.state.interior.yaw + Math.PI - 0.9;
  L.rig.dist = 3.4;
  L.rig.pitch = 0.3;
});
await page.waitForTimeout(300);
await shot(page, "gather");
console.log("indoor prompt while gathering:", pr);
check(/Let go of the shot ski/.test(pr ?? ""), "while gathering the prompt offers 'Q: Let go of the shot ski'");
// countdown
const count = await until(page, () => window.__levi.state.shotski?.run?.phase === "count", null, 8000);
await page.evaluate(() => {
  const L = window.__levi;
  L.rig.yaw = L.state.interior.yaw + Math.PI / 2;
  L.rig.dist = 3.0;
  L.rig.pitch = 0.35;
});
await page.waitForTimeout(400);
await shot(page, "count_side");
const r = await run();
console.log("indoor run", JSON.stringify(r));
check(!!count && r?.ph === "count" && r.who.filter((w) => w === 0).length === 3, `countdown running with 3 NPCs on the ski (${JSON.stringify(r?.who)})`);
checkNoErrors("shotski", page);
await finish(browser);
