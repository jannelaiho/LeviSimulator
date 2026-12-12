// Delivery runs, one player offline (src/jobs): a board stands beside Pitsa Factory, E there takes a run to another
// venue with the waypoint arrow on it, E at that venue's door hands it over and pays with a tip, and the venue's own
// door takes E again afterwards.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, watchErrors, checkNoErrors, boot, shot, skipFlagOff, worldTo } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await page.routeWebSocket(/.*/, (ws) => ws.close());
await boot(page, { query: "&lowgfx=1" });
if (!(await page.evaluate(() => !!window.__levi.jobs))) await skipFlagOff(browser, "odd_jobs");
await worldTo(page, 13 * 60);

// one E tap as a single key event pair: a slow software frame can turn a held press into Hold E
const tapE = () =>
  page.evaluate(() => {
    for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { code: "KeyE", key: "e", bubbles: true }));
  });
// teleport to (x, z) facing (tx, tz), so the thing in front wins E over a passer-by or litter at the side
const goTo = async (x, z, what, tx, tz) => {
  const yaw = Math.atan2(-(tx - x), -(tz - z));
  await page.evaluate(([x, z, yaw]) => window.__levi.commands.push({ type: "teleport", x, z, yaw }), [x, z, yaw]);
  const there = await until(page, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 1.5, [x, z], 8000);
  check(!!there, `stood at ${what}`);
  await page.waitForTimeout(600);
};

const boards = await page.evaluate(() => window.__levi.jobs.boards());
check(boards.length === 3, `three delivery boards (${boards.map((b) => `${b.venue} ${b.what}`).join(", ")})`);
const pizza = boards.find((b) => b.venue === "v17");
check(!!pizza, "the pizza board stands at Pitsa Factory");

await goTo(pizza.stand[0], pizza.stand[1], "the pizza board", pizza.x, pizza.z);
await shot(page, "board");
console.log(
  "at board:",
  JSON.stringify(
    await page.evaluate((b) => {
      const p = window.__levi.state.player;
      return {
        mode: p.mode,
        toBoard: Math.hypot(p.x - b.x, p.z - b.z),
        toDoor: Math.hypot(p.x - b.door[0], p.z - b.door[1]),
        prompt: document.querySelector(".hud-prompt")?.textContent ?? null,
      };
    }, pizza),
  ),
);
let run = null;
for (let i = 0; i < 6 && !run; i++) {
  await tapE();
  run = await until(page, () => window.__levi.jobs.run(), null, 1500);
}
check(!!run, "E at the board takes a delivery run");
console.log("run:", JSON.stringify(run));
check(run.dist >= 200 && run.pay > 15 && run.limit > 60, `the run goes ${run.dist} m to ${run.toName} for €${run.pay} in ${run.limit} s`);
const arrow = await until(page, () => window.__levi.events.tracked?.key === "job", null, 4000);
check(!!arrow, "the waypoint arrow points at the delivery door");

const money0 = await page.evaluate(() => window.__levi.state.stats.money);
const door = await page.evaluate((id) => window.__levi.world.features.venues.find((v) => v.id === id), run.to);
const ox = run.x - door.x,
  oz = run.z - door.z,
  ol = Math.hypot(ox, oz) || 1;
await goTo(run.x + (ox / ol) * 1.5, run.z + (oz / ol) * 1.5, `the door of ${run.toName}`, run.x, run.z);
await until(page, () => (document.querySelector(".hud-prompt")?.textContent ?? "").includes("Hand over"), null, 4000);
console.log("at door:", await page.evaluate(() => document.querySelector(".hud-prompt")?.textContent ?? null));
const prompt = await page.evaluate(() => (document.querySelector(".hud-prompt")?.textContent ?? "").includes("Hand over the pizzas"));
check(prompt, "the prompt offers to hand over the pizzas");
let paid = null;
for (let i = 0; i < 6 && !paid; i++) {
  await tapE();
  paid = await until(page, (m) => !window.__levi.jobs.run() && window.__levi.state.stats.money > m, money0, 1500);
}
const money1 = await page.evaluate(() => window.__levi.state.stats.money);
check(!!paid && money1 - money0 > run.pay, `delivered on time for €${money1 - money0} (pay €${run.pay} and a tip)`);
check(!(await page.evaluate(() => window.__levi.events.jobTarget)), "the waypoint is gone after the hand-over");
await until(page, () => (document.querySelector(".hud-prompt")?.textContent ?? "").includes("Enter "), null, 4000);
const doorPrompt = await page.evaluate(() => (document.querySelector(".hud-prompt")?.textContent ?? "").includes("Enter "));
check(doorPrompt, "the venue's own door takes E again");

checkNoErrors("jobs", page);
await finish(browser);
