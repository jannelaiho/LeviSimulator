// e2e: ios full
// covers: game/src/ui/device.ts
// covers: game/src/render/quality.ts
// covers: game/src/render/budget.ts
// covers: game/src/render/index.ts
// covers: game/src/render/atmosphere.ts
// covers: game/src/render/next/
// covers: game/src/world/sky.ts
// iOS smoke test: WebKit with an iPhone 13 landscape profile: the game boots, a character can be made, the intro skips,
// the game runs for a few seconds on the phone render budget without errors / a page crash.
import { webkit, devices } from "playwright";
import { BASE, SLOW, check, exception, finish, skip, until, shot, skipIntro } from "../lib.mjs";
const browser = await webkit.launch();
const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
const page = await ctx.newPage();
const errors = [],
  warnings = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message + "\n" + (e.stack || "").split("\n").slice(0, 3).join("\n")));
page.on("console", (m) => {
  if (m.type() === "error") errors.push("error: " + m.text().slice(0, 300));
  else if (m.type() === "warning") warnings.push("warning: " + m.text().slice(0, 300));
});
page.on("crash", () => errors.push("PAGE CRASHED"));
await page.goto(`${BASE}/manifest.webmanifest`).catch(() => {});
if (!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2")).catch(() => false)))
  await skip(browser, "ios: this WebKit has no WebGL 2 here (no GPU?), the game cannot start");
await page.goto(`${BASE}/?debug&season=off&wx=calm`);
const titleIn = (ms) =>
  page.waitForSelector(".title.show", { timeout: ms }).then(
    () => true,
    () => false,
  );
let title = await titleIn(100000 * SLOW);
if (!title) {
  const where = await page
    .evaluate(() => ({ ready: document.readyState, canvas: !!document.querySelector("canvas"), text: document.body?.innerText.slice(0, 160) }))
    .catch((e) => "page does not answer: " + e.message.split("\n")[0]);
  console.log("title did not show; page:", JSON.stringify(where), "| errors:", errors.slice(0, 3).join(" | ") || "none", "| reloading once");
  await page.reload().catch(() => {});
  title = await titleIn(120000 * SLOW);
}
check(title, "title shown");
await shot(page, "title");
const info = () =>
  page.evaluate(() => {
    const r = window.__levi?.renderer;
    const R = r?.renderer ?? r;
    const inf = R?.info;
    return {
      mode: window.__levi?.state.player.mode,
      hall: window.__levi?.state.interior?.id === "airport",
      frame: inf?.render?.frame,
      mem: inf?.memory,
      calls: inf?.render?.calls,
      tris: inf?.render?.triangles,
      px: R?.getPixelRatio?.(),
      canvas: [R?.domElement?.width, R?.domElement?.height],
    };
  });
let last = null;
try {
  const clk = (sel) => page.evaluate((q) => document.querySelector(q).click(), sel);
  const has = (sel) => until(page, (q) => !!document.querySelector(q), sel, 10000);
  await has(".pf-acts [data-k=new]");
  await clk(".pf-acts [data-k=new]");
  await has("[data-k=ok]");
  await clk("[data-k=ok]");
  await until(page, () => /Play as|Continue as/.test(document.querySelector(".pf-acts [data-k=play]")?.textContent ?? ""), null, 10000);
  await clk(".pf-acts [data-k=play]");
  check(await skipIntro(page, { synthetic: true }), "character made, intro skipped, HUD up");
  const samples = [];
  for (let i = 0; i < 4; i++) {
    samples.push((last = await info()));
    console.log(last);
    if (i < 3) await page.waitForTimeout(1600);
  }
  const f = samples.map((s) => s.frame);
  check(f[3] > f[0] + 3, `rendering: ${f[3] - f[0]} frames in 4.8 s`);
  check(
    // a new trip starts in the Kittilä airport hall, where the player walks "inside"
    samples.every((s) => s.mode === "walk" || (s.mode === "inside" && s.hall)),
    "player on foot throughout (in the airport hall or in Levi)",
  );
  const g = samples.map((s) => s.mem?.geometries ?? 0),
    tx = samples.map((s) => s.mem?.textures ?? 0);
  check(
    Math.max(...g.slice(1)) - Math.min(...g.slice(1)) < 60 && Math.max(...tx.slice(1)) - Math.min(...tx.slice(1)) < 20,
    `GPU memory flat (geometries ${g.join("/")}, textures ${tx.join("/")})`,
  );
  check(last.px === 1, `phone budget: pixel ratio ${last.px}, canvas ${last.canvas.join("x")}, ${last.calls} draw calls, ${last.tris} triangles`);
} catch (e) {
  await exception(e);
}
await shot(page, "game");
if (warnings.length) console.log(warnings.join("\n"));
console.log(errors.join("\n") || "no errors");
check(errors.length === 0, `no page errors / console errors / crash (${errors.length})`);
await finish(browser);
