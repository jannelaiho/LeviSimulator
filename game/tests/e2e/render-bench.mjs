// Renderer comparison: load time, memory, frame time, draw calls and a screenshot per stop, for one build and one
// setup per run. Compare a build with RENDER_NEXT_ENABLED off against one with it on, and that build with ?webgpu.
// Frame times only mean something on a real GPU (macOS); on software WebGL use it for memory and pictures.
//
//   node tests/e2e/render-bench.mjs <base url> <out dir> <label> [--tier high|medium|low] [--phone] [--webgpu]
//        [--date MM-DD] [--time HH:MM] [--seconds 5] [--at "square;front;summit;x/z"] [--headed]
//
// Prints one line of JSON. --phone is iPhone 13 in landscape (its screen size, pixel ratio and touch).
import fs from "node:fs";
import path from "node:path";
import { chromium, devices } from "playwright";
import { GPU_ARGS, enterGame, neutralQuery, waitTitle, watchErrors, worldTo, until } from "./lib.mjs";

const a = process.argv.slice(2);
const [base, out, label] = a;
if (!base || !out || !label) {
  console.error(
    "usage: node tests/e2e/render-bench.mjs <base url> <out dir> <label> [--tier t] [--phone] [--webgpu] [--date MM-DD] [--time HH:MM] [--seconds n] [--at stops]",
  );
  process.exit(2);
}
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const has = (k) => a.includes(`--${k}`);
const tier = opt("tier", "high");
const phone = has("phone");
const webgpu = has("webgpu");
const seconds = Number(opt("seconds", 5));
const stops = opt("at", "square;front").split(";");
fs.mkdirSync(out, { recursive: true });

// uncapped frames, so a frame's time is the work it took rather than the display's refresh
const args = [...GPU_ARGS, "--enable-precise-memory-info", "--js-flags=--expose-gc", "--disable-gpu-vsync", "--disable-frame-rate-limit"];
if (webgpu) args.push("--enable-unsafe-webgpu");
// --headed: a visible window, where a headless browser offers no WebGPU adapter
const browser = await chromium.launch({ args, channel: "chromium", headless: !has("headed") });
const res = { label, tier, phone, webgpu };
// every console message of the page, for a run that never gets far enough to report anything else
const consoleLines = [];
try {
  const ctx = await browser.newContext(phone ? { ...devices["iPhone 13 landscape"] } : { viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((t) => localStorage.setItem("levisim.gfx", t), tier);
  const page = watchErrors(await ctx.newPage());
  page.on("console", (m) => consoleLines.push(`${m.type()}: ${m.text().slice(0, 300)}`));
  page.on("pageerror", (e) => consoleLines.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.setDefaultTimeout(180000);
  const date = opt("date", "");
  const q = `${webgpu ? "&webgpu" : ""}${date ? `&date=2027-${date}T12:00` : ""}`;
  const t0 = Date.now();
  await page.goto(`${base.replace(/\/$/, "")}/?debug${q}${neutralQuery(q)}`);
  await waitTitle(page);
  res.titleMs = Date.now() - t0;
  const heap = () => page.evaluate(() => (globalThis.gc?.(), Math.round(performance.memory.usedJSHeapSize / 1048576)));
  res.titleHeapMB = await heap();
  await enterGame(page);
  res.inGameMs = Date.now() - t0;
  res.backend = await page.evaluate(() => {
    const r = window.__levi.renderer;
    return r.isWebGPURenderer ? (r.backend.isWebGPUBackend ? "webgpu" : "webgpu on webgl2") : "webgl";
  });
  await page.evaluate(() => (window.__leviWeather.force = { snow: 0, cloud: 0 }));
  if (opt("time", "")) {
    const [h, m] = opt("time").split(":").map(Number);
    await worldTo(page, h * 60 + m);
  }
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
    const perf = await page.evaluate(
      (ms) =>
        new Promise((done) => {
          const dt = [];
          let last = performance.now();
          const t0 = last;
          const f = () => {
            const n = performance.now();
            dt.push(n - last);
            last = n;
            if (n - t0 < ms) return requestAnimationFrame(f);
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
    res.stops.push({ where, shot, ...perf });
  }
  res.gameHeapMB = await heap();
  res.hiddenGlsl = await page.evaluate(() => [...(window.__levi.renderNext?.hiddenGlsl ?? [])]);
  res.errors = page.errors.slice(0, 8).map((e) => e.slice(0, 240));
} catch (e) {
  res.error = String(e).split("\n")[0].slice(0, 300);
  res.console = consoleLines.filter((l) => !/^(debug|log): \[wrangler/.test(l)).slice(-25);
} finally {
  await browser.close();
}
console.log(JSON.stringify(res));
