// Frames a second, main-thread busy time and renderer/GPU CPU time per scene. Run on a real GPU (macOS); on software WebGL the numbers say little.
// node tests/e2e/power-bench.mjs <base url> <label> [--tier high|medium|low] [--seconds 15] [--fps 30|60|0] [--profile "village square"] [--date YYYY-MM-DD[THH:MM]] [--time HH:MM]
//   [--vs <base url B> [--vs-label <label B>] [--rounds 2]]  A/B: both builds open in tabs of one browser and each scene is measured on A and B in turn (order flips each round), so a run compares them under the same load; the table shows load average and the mean and difference per scene
import os from "node:os";
import { chromium } from "playwright";
import { GPU_ARGS, enterGame, neutralQuery, setClock, waitTitle, until } from "./lib.mjs";

const a = process.argv.slice(2);
const [base, label] = a;
if (!base || !label) {
  console.error("usage: node tests/e2e/power-bench.mjs <base url> <label> [--tier t] [--seconds n] [--fps n] [--date d] [--time HH:MM]");
  process.exit(2);
}
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const tier = opt("tier", "high");
const seconds = Number(opt("seconds", 15));
const fps = opt("fps", "");
const profile = opt("profile", "");
const date = opt("date", "");
const time = opt("time", "");
const dateQuery = date ? `&date=${encodeURIComponent(date)}` : "";
const vs = opt("vs", "");
const rounds = Math.max(1, Number(opt("rounds", vs ? 2 : 1)));
const labels = vs ? [label, opt("vs-label", `${label}-vs`)] : [label];
const bases = vs ? [base, vs] : [base];
const hot = new Map();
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

// a click on a tab that stopped drawing can wait for ever: end the run when no step has finished for this long
const STALL_MS = Math.max(300, seconds * 4) * 1000;
let stall;
const progress = (step) => {
  clearTimeout(stall);
  stall = setTimeout(() => {
    console.log(JSON.stringify({ label, error: `stuck after ${step}: nothing for ${STALL_MS / 1000} s` }));
    process.exit(1);
  }, STALL_MS);
};
progress("start");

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
  ctx.setDefaultTimeout(180000);
  const sessions = [];
  for (const [i, b] of bases.entries()) {
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Performance.enable");
    if (profile) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
    }
    sessions.push({ label: labels[i], base: b.replace(/\/$/, ""), page, cdp });
  }
  // count draws to the screen: the last pass of a frame renders to the canvas, with or without post-processing
  const hook = (page) =>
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
  const metrics = async (cdp) => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const measure = async (se, scene, round) => {
    const { page, cdp } = se;
    await page.bringToFront();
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
    const load0 = os.loadavg()[0];
    const [c0, m0, t0] = [await cpu(), await metrics(cdp), Date.now()];
    if (profile === scene) await cdp.send("Profiler.start");
    await page.waitForTimeout(seconds * 1000);
    if (profile === scene) hot.set(se.label, topFunctions((await cdp.send("Profiler.stop")).profile));
    const [c1, m1, t1] = [await cpu(), await metrics(cdp), Date.now()];
    const d1 = await page.evaluate(() => window.__benchDraws ?? 0);
    const s = (t1 - t0) / 1000;
    const pct = (k) => Math.round((100 * ((c1[k] ?? 0) - (c0[k] ?? 0))) / s);
    const row = {
      label: se.label,
      scene,
      round,
      loadAvg: +Math.max(load0, os.loadavg()[0]).toFixed(1),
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
    progress(`${scene} ${se.label}`);
  };
  const measureAll = async (scene) => {
    for (let r = 0; r < rounds; r++) for (const se of r % 2 ? [...sessions].reverse() : sessions) await measure(se, scene, r + 1);
  };
  const each = async (fn) => {
    for (const se of sessions) {
      await se.page.bringToFront();
      await fn(se);
      progress(`a setup step on ${se.label}`);
    }
  };
  await each(async ({ page, base }) => {
    await page.goto(`${base}/?debug${dateQuery}${neutralQuery(dateQuery)}`);
    await waitTitle(page);
    await hook(page);
  });
  await measureAll("title");
  await each(async ({ page }) => {
    await enterGame(page);
    if (time) await setClock(page, time);
    await hook(page);
  });
  const go = (page, where) =>
    page.evaluate((w) => {
      const W = window.__levi.world;
      const sp = (id) => W.features.spawns.find((s) => s.id === id);
      const [x, z] = w === "square" ? (W.stats?.square ?? W.square) : [sp(w).x, sp(w).z];
      window.__levi.commands.push({ type: "teleport", x, z: z + 8, yaw: 3.1 });
      return [x, z + 8];
    }, where);
  const scene = async (name, where) => {
    await each(async ({ page }) => {
      const at = await go(page, where);
      await until(page, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 3, at, 15000);
    });
    await measureAll(name);
  };
  await scene("village square", "square");
  await scene("front slope", "frontslope");
  await each(({ page }) => page.keyboard.press("KeyM"));
  await measureAll("big map open");
  await each(({ page }) => page.keyboard.press("Escape"));
} catch (e) {
  console.log(JSON.stringify({ label, error: String(e).split("\n")[0].slice(0, 300) }));
  process.exitCode = 1;
} finally {
  await browser.close();
  clearTimeout(stall);
}
const mean = (rs, k) => rs.reduce((t, r) => t + r[k], 0) / rs.length;
const table = (rs) => {
  console.log("scene            round  load  draws/s  rAF/s  main%  script%  renderer%  gpu%  browser%  calls");
  for (const r of rs)
    console.log(
      `${r.scene.padEnd(16)} ${String(r.round).padStart(5)} ${String(r.loadAvg).padStart(5)} ${String(r.drawsPerS).padStart(8)} ${String(r.rafPerS).padStart(6)} ${String(r.mainBusyPct).padStart(6)} ${String(r.scriptPct).padStart(8)} ${String(r.rendererCpuPct).padStart(10)} ${String(r.gpuCpuPct).padStart(5)} ${String(r.browserCpuPct).padStart(9)} ${String(r.calls).padStart(6)}`,
    );
};
for (const l of labels) {
  console.log(`\n${l} (tier ${tier}${fps ? `, fps ${fps}` : ""}, ${seconds} s a scene${rounds > 1 ? `, ${rounds} rounds` : ""})`);
  table(rows.filter((r) => r.label === l));
}
if (vs) {
  console.log(`\n${labels[1]} against ${labels[0]}, mean of ${rounds} rounds (positive draws/s is faster; negative main% is less work)`);
  console.log("scene            load A/B   draws/s A -> B          main% A -> B     script% A -> B");
  for (const scene of new Set(rows.map((r) => r.scene))) {
    const a = rows.filter((r) => r.label === labels[0] && r.scene === scene);
    const b = rows.filter((r) => r.label === labels[1] && r.scene === scene);
    if (!a.length || !b.length) continue;
    const d = (k) => `${mean(a, k).toFixed(1)} -> ${mean(b, k).toFixed(1)} (${(((mean(b, k) - mean(a, k)) / (mean(a, k) || 1)) * 100).toFixed(0)}%)`;
    console.log(
      `${scene.padEnd(16)} ${mean(a, "loadAvg").toFixed(1)}/${mean(b, "loadAvg").toFixed(1)}   ${d("drawsPerS")}   ${d("mainBusyPct")}   ${d("scriptPct")}`,
    );
  }
}
for (const [l, lines] of hot) console.log(`\nCPU profile of ${profile}, ${l}\n${lines.join("\n")}`);
