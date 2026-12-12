// What the game costs the machine as a player sees it: frames drawn a second, main-thread busy time, and CPU time
// of the browser's renderer and GPU processes, per scene, with vsync on in a visible window. Run it on a real GPU
// (macOS) against two builds to compare; on software WebGL the numbers say little.
//
//   node tests/e2e/power-bench.mjs <base url> <label> [--tier high|medium|low] [--seconds 15] [--fps 30|60|0] [--profile "village square"]
//
// Prints one JSON line per scene and a summary table. --fps sets the frame-rate setting (default: the game's own).
import { chromium } from "playwright";
import { GPU_ARGS, enterGame, neutralQuery, waitTitle, until } from "./lib.mjs";

const a = process.argv.slice(2);
const [base, label] = a;
if (!base || !label) {
  console.error("usage: node tests/e2e/power-bench.mjs <base url> <label> [--tier t] [--seconds n] [--fps n]");
  process.exit(2);
}
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const tier = opt("tier", "high");
const seconds = Number(opt("seconds", 15));
const fps = opt("fps", "");
// --profile <scene>: a CPU profile of that scene, printed as the functions with the most self time
// (build with `npx vite build --minify false` for readable names)
const profile = opt("profile", "");
let hot = [];
const topFunctions = (p) => {
  const per = (p.endTime - p.startTime) / 1000 / p.samples.length;
  const node = new Map(p.nodes.map((n) => [n.id, n.callFrame]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const key = (id) => {
    const f = node.get(id);
    return `${f.functionName || "(anonymous)"} ${f.url.split("/").pop()}:${f.lineNumber + 1}`;
  };
  const self = new Map();
  const total = new Map();
  for (const id of p.samples) {
    self.set(key(id), (self.get(key(id)) ?? 0) + per);
    // time in a function and everything it called, each function once per sample however deep it recurses
    const seen = new Set();
    for (let n = id; n !== undefined; n = parent.get(n)) seen.add(key(n));
    for (const k of seen) total.set(k, (total.get(k) ?? 0) + per);
  }
  const s = (p.endTime - p.startTime) / 1e6;
  const top = (m, n) =>
    [...m]
      .sort((x, y) => y[1] - x[1])
      .slice(0, n)
      .map(([k, ms]) => `${(ms / s).toFixed(1).padStart(7)} ms/s  ${k}`);
  return ["self time:", ...top(self, 30), "", "total time (with callees):", ...top(total, 60)];
};

const browser = await chromium.launch({ args: GPU_ARGS, channel: "chromium", headless: false });
const bcdp = await browser.newBrowserCDPSession();
const rows = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
  await ctx.addInitScript(
    ([t, f]) => {
      localStorage.setItem("levisim.gfx", t);
      if (f) localStorage.setItem("levisim.fps", f);
    },
    [tier, fps],
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(180000);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  if (profile) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
  }
  await page.goto(`${base.replace(/\/$/, "")}/?debug${neutralQuery("")}`);
  await waitTitle(page);
  // count draws to the screen: the last pass of a frame renders to the canvas, with or without post-processing
  const hook = () =>
    page.evaluate(() => {
      const r = window.__levi?.renderer;
      if (!r || r.__benchHooked) return;
      r.__benchHooked = true;
      window.__benchDraws = 0;
      const render = r.render.bind(r);
      r.render = (s, c) => {
        if (r.getRenderTarget() === null) window.__benchDraws++;
        return render(s, c);
      };
    });
  const cpu = async () => {
    const { processInfo } = await bcdp.send("SystemInfo.getProcessInfo");
    const by = {};
    for (const p of processInfo) by[p.type] = (by[p.type] ?? 0) + p.cpuTime;
    return by;
  };
  const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const measure = async (scene) => {
    await page.waitForTimeout(3000);
    const raf = page.evaluate(
      (ms) =>
        new Promise((done) => {
          let n = 0;
          const t0 = performance.now();
          const f = () => (n++, performance.now() - t0 < ms ? requestAnimationFrame(f) : done(n));
          requestAnimationFrame(f);
        }),
      seconds * 1000,
    );
    const d0 = await page.evaluate(() => window.__benchDraws ?? 0);
    const [c0, m0, t0] = [await cpu(), await metrics(), Date.now()];
    if (profile === scene) await cdp.send("Profiler.start");
    await page.waitForTimeout(seconds * 1000);
    if (profile === scene) hot = topFunctions((await cdp.send("Profiler.stop")).profile);
    const [c1, m1, t1] = [await cpu(), await metrics(), Date.now()];
    const d1 = await page.evaluate(() => window.__benchDraws ?? 0);
    const s = (t1 - t0) / 1000;
    const pct = (k) => Math.round((100 * ((c1[k] ?? 0) - (c0[k] ?? 0))) / s);
    const row = {
      label,
      scene,
      drawsPerS: +((d1 - d0) / s).toFixed(1),
      rafPerS: +((await raf) / seconds).toFixed(1),
      mainBusyPct: Math.round((100 * (m1.TaskDuration - m0.TaskDuration)) / s),
      scriptPct: Math.round((100 * (m1.ScriptDuration - m0.ScriptDuration)) / s),
      rendererCpuPct: pct("renderer"),
      gpuCpuPct: pct("GPU"),
      browserCpuPct: pct("browser"),
      calls: await page.evaluate(() => window.__levi.renderer.info.render.calls),
    };
    rows.push(row);
    console.log(JSON.stringify(row));
  };
  await hook();
  await measure("title");
  await enterGame(page);
  await hook();
  const go = (where) =>
    page.evaluate((w) => {
      const W = window.__levi.world;
      const sp = (id) => W.features.spawns.find((s) => s.id === id);
      const [x, z] = w === "square" ? (W.stats?.square ?? W.square) : [sp(w).x, sp(w).z];
      window.__levi.commands.push({ type: "teleport", x, z: z + 8, yaw: 3.1 });
      return [x, z + 8];
    }, where);
  const at = await go("square");
  await until(page, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, at, 15000);
  await measure("village square");
  const at2 = await go("frontslope");
  await until(page, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, at2, 15000);
  await measure("front slope");
  await page.keyboard.press("KeyM");
  await measure("big map open");
  await page.keyboard.press("Escape");
} catch (e) {
  console.log(JSON.stringify({ label, error: String(e).split("\n")[0].slice(0, 300) }));
} finally {
  await browser.close();
}
console.log(`\n${label} (tier ${tier}${fps ? `, fps ${fps}` : ""}, ${seconds} s a scene)`);
console.log("scene            draws/s  rAF/s  main%  script%  renderer%  gpu%  browser%  calls");
for (const r of rows)
  console.log(
    `${r.scene.padEnd(16)} ${String(r.drawsPerS).padStart(7)} ${String(r.rafPerS).padStart(6)} ${String(r.mainBusyPct).padStart(6)} ${String(r.scriptPct).padStart(8)} ${String(r.rendererCpuPct).padStart(10)} ${String(r.gpuCpuPct).padStart(5)} ${String(r.browserCpuPct).padStart(9)} ${String(r.calls).padStart(6)}`,
  );
if (hot.length) console.log(`\nCPU profile of ${profile}\n${hot.join("\n")}`);
