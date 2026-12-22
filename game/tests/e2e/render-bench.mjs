// Frame times only mean something on a real GPU (macOS); on software WebGL use it for memory and pictures.
// For a second build, serve it too: npx vite preview --outDir <dir> --port <other> --strictPort --bypass-lock
// node tests/e2e/render-bench.mjs <base url> <out dir> <label> [--tier high|medium|low] [--phone] [--date MM-DD] [--time HH:MM] [--seconds 5] [--at "square;front;summit;x/z"] [--headed]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, devices } from "playwright";
import { GPU_ARGS, enterGame, neutralQuery, setClock, waitTitle, watchErrors, until } from "./lib.mjs";

const a = process.argv.slice(2);
const [base, out, label] = a;
if (!base || !out || !label) {
  console.error(
    "usage: node tests/e2e/render-bench.mjs <base url> <out dir> <label> [--tier t] [--phone] [--date MM-DD] [--time HH:MM] [--seconds n] [--at stops]",
  );
  process.exit(2);
}
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const has = (k) => a.includes(`--${k}`);
const tier = opt("tier", "high");
const phone = has("phone");
const seconds = Number(opt("seconds", 5));
const stops = opt("at", "square;front").split(";");
fs.mkdirSync(out, { recursive: true });

// uncapped frames, so a frame's time is the work it took rather than the display's refresh
const args = [...GPU_ARGS, "--enable-precise-memory-info", "--js-flags=--expose-gc", "--disable-gpu-vsync", "--disable-frame-rate-limit"];
// --headed: some GPUs need a visible window to draw at full speed
const browser = await chromium.launch({ args, channel: "chromium", headless: !has("headed") });
const res = { label, tier, phone };
// every console message of the page, for a run that never gets far enough to report anything else
const consoleLines = [];
try {
  const ctx = await browser.newContext(phone ? { ...devices["iPhone 13 landscape"] } : { viewport: { width: 1280, height: 720 } });
  // every frame limit off (the setting, the fast-screen cap, quiet mode, the unfocused window's): a skipped frame is not work
  await ctx.addInitScript((t) => {
    localStorage.setItem("levisim.gfx", t);
    localStorage.setItem("levisim.fps", "0");
    localStorage.setItem("levisim.cap40", "0");
    localStorage.setItem("levisim.quiet", "0");
    document.hasFocus = () => true;
  }, tier);
  const page = watchErrors(await ctx.newPage());
  page.on("console", (m) => consoleLines.push(`${m.type()}: ${m.text().slice(0, 300)}`));
  page.on("pageerror", (e) => consoleLines.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.setDefaultTimeout(180000);
  const date = opt("date", "");
  // with --date the season runs live; without it the neutral season keeps runs comparable
  const q = date ? "&season=live" : "";
  const t0 = Date.now();
  await page.goto(`${base.replace(/\/$/, "")}/?debug${q}${neutralQuery(q)}`);
  await waitTitle(page);
  res.titleMs = Date.now() - t0;
  const heap = () => page.evaluate(() => (globalThis.gc?.(), Math.round(performance.memory.usedJSHeapSize / 1048576)));
  res.titleHeapMB = await heap();
  await enterGame(page);
  res.inGameMs = Date.now() - t0;
  if (date) await page.evaluate((d) => window.__leviSeason.setDate(d), date);
  await page.evaluate(() => (window.__leviWeather.force = { snow: 0, cloud: 0 }));
  if (opt("time", "")) await setClock(page, opt("time"));
  // a frame counts only when the game drew to the screen in it
  await page.evaluate(() => {
    const r = window.__levi.renderer;
    const render = r.render.bind(r);
    r.render = (s, c) => {
      if (r.getRenderTarget() === null) window.__benchDrew = true;
      return render(s, c);
    };
  });
  res.stops = [];
  for (const s of stops) {
    const [where, yaw = "3.1", dist = "14", pitch = "0.1"] = s.split(",");
    const p = await page.evaluate((w) => {
      const W = window.__levi.world;
      const spawn = (id) => W.features.spawns.find((s) => s.id === id);
      if (w === "square") {
        const [x, z] = W.stats?.square ?? W.square;
        return [x, z + 8];
      }
      if (w === "front") return [spawn("frontslope").x, spawn("frontslope").z];
      if (w === "summit") return [spawn("summit").x, spawn("summit").z];
      return w.split("/").map(Number);
    }, where);
    await page.evaluate(([x, z, yaw]) => window.__levi.commands.push({ type: "teleport", x, z, yaw }), [p[0], p[1], Number(yaw)]);
    await until(page, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, p, 15000);
    await page.evaluate(
      ([yaw, dist, pitch]) => {
        const r = window.__levi.rig;
        Object.assign(r, { yaw, dist, pitch, autoFollow: false });
        r.snap();
      },
      [Number(yaw), Number(dist), Number(pitch)],
    );
    await page.waitForTimeout(3000);
    const shot = path.join(out, `${label}-${where.replace(/\W/g, "_")}.png`);
    await page.screenshot({ path: shot });
    const load0 = os.loadavg()[0];
    const perf = await page.evaluate(
      (ms) =>
        new Promise((done, fail) => {
          const dt = [];
          let last = null;
          const t0 = performance.now();
          window.__benchDrew = false;
          const f = () => {
            const n = performance.now();
            if (window.__benchDrew) {
              if (last !== null) dt.push(n - last);
              last = n;
              window.__benchDrew = false;
            }
            if (n - t0 > ms + 60000 && !dt.length) return fail(new Error("the game drew no frames"));
            if (n - t0 < ms || !dt.length) return requestAnimationFrame(f);
            dt.sort((x, y) => x - y);
            const r = window.__levi.renderer.info.render;
            done({
              frames: dt.length,
              medianMs: +dt[dt.length >> 1].toFixed(2),
              p90Ms: +dt[Math.floor(dt.length * 0.9)].toFixed(2),
              calls: r.calls ?? r.drawCalls,
              triangles: r.triangles,
            });
          };
          requestAnimationFrame(f);
        }),
      seconds * 1000,
    );
    res.stops.push({ where, shot, loadAvg: +Math.max(load0, os.loadavg()[0]).toFixed(1), ...perf });
  }
  res.gameHeapMB = await heap();
  res.errors = page.errors.slice(0, 8).map((e) => e.slice(0, 240));
} catch (e) {
  res.error = String(e).split("\n")[0].slice(0, 300);
  process.exitCode = 1;
  res.console = consoleLines.filter((l) => !/^(debug|log): \[wrangler/.test(l)).slice(-25);
} finally {
  await browser.close();
}
console.log(JSON.stringify(res));
