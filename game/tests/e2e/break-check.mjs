// Breaks the built game in the ways players could meet and tells which of them left a fault report. Run it by hand after
// changing game/src/telemetry or the inline reporter in index.html:
//   node tests/e2e/break-check.mjs [regex of breakage names]
// It builds the game itself and serves it on a local Worker with a made-up statistics key. The page is opened as
// http://game.test, because reports are off on localhost and with ?debug. Never point it at the live game.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
import { GPU_ARGS, suppressDraws } from "./lib.mjs";

const game = path.resolve(import.meta.dirname, "../..");
const RELEASE = "v9.9.9";
const AT_ONCE = 3;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let port;
const onServer = (url) => url.replace("game.test", "127.0.0.1");
/** Serves the scripts that match `url` changed by `change`; the returned count says how often that changed anything. */
const rewrite = (url, change) => async (context) => {
  let hits = 0;
  await context.route(url, async (route) => {
    const response = await route.fetch({ url: onServer(route.request().url()) });
    const text = await response.text();
    const body = change(text);
    if (body !== text) hits++;
    await route.fulfill({ response, body });
  });
  return () => hits;
};
const refuse =
  (url, status = 404) =>
  async (context) => {
    let hits = 0;
    await context.route(url, (route) => (hits++, route.fulfill({ status, body: "no" })));
    return () => hits;
  };
const before = (run) => async (context) => (await context.addInitScript(run), () => 1);
const untouched = async () => () => 1;

// `kind` is the report each breakage must leave. The patterns read minified code: when one no longer matches, the run says so.
const BREAKAGES = {
  "nothing broken": { kind: null, set: untouched, wait: 8000 },
  "throw in every frame": {
    kind: "error",
    set: rewrite(/\/assets\/.*\.js/, (t) =>
      t.replace("requestAnimationFrame(this.frame)", "requestAnimationFrame(this.frame),(window.__n=(window.__n||0)+1)>1&&window.nope.player"),
    ),
  },
  "a feature's frame hook throws": {
    kind: "caught",
    set: rewrite(/\/assets\/.*\.js/, (t) =>
      t.replace(/(\w)\.fn\((\w)\)\}catch/, (_, hook, arg) => `${hook}.fn(${arg});if(${hook}.id==="ride")throw Error("broken on purpose")}catch`),
    ),
  },
  "first script missing": { kind: "start", set: refuse(/\/assets\/index-.*\.js/) },
  "a script the first one needs is missing": { kind: "start", set: refuse(/\/assets\/sim-.*\.js/) },
  "a script this browser cannot read": { kind: "start", set: rewrite(/\/assets\/sim-.*\.js/, (t) => `let = = 1;${t}`) },
  "a room's script missing": { kind: "caught", set: refuse(/\/assets\/build-.*\.js/), wait: 12_000 },
  "the features after the title missing": { kind: "caught", play: true, set: refuse(/\/assets\/late-.*\.js/), wait: 60_000 },
  "world data missing": { kind: "reject", set: refuse(/\/world\/features/) },
  "the look fails to load": { kind: "caught", set: refuse(/\/assets\/painted-.*\.js/) },
  "graphics lost": {
    kind: "gl",
    set: untouched,
    act: (page) => page.evaluate(() => document.querySelector("canvas.gl").dispatchEvent(new Event("webglcontextlost", { cancelable: true }))),
  },
  "no 3D graphics at all": {
    kind: "reject",
    set: before(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return /webgl/.test(kind) ? null : real.call(this, kind, ...rest);
      };
    }),
  },
  "a shader does not build": {
    kind: "shader",
    draws: true,
    wait: 30_000,
    set: before(() => {
      const gl = WebGL2RenderingContext.prototype;
      const real = gl.shaderSource;
      let n = 0;
      gl.shaderSource = function (shader, source) {
        return real.call(this, shader, ++n === 6 ? `${source}\nbroken on purpose` : source);
      };
    }),
  },
  "storage full": {
    kind: "caught",
    play: true,
    set: before(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    }),
  },
  "server refuses rooms": {
    kind: "room",
    play: true,
    wait: 95_000,
    set: async (context) => {
      await context.addInitScript(() => localStorage.setItem("levi.airport.played", "1"));
      await context.routeWebSocket(/.*/, (socket) => socket.close());
      return refuse(/\/api\/(?!ev)/, 503)(context);
    },
  },
  "a player's text in an error": {
    kind: "error",
    set: untouched,
    act: (page) => page.evaluate(() => void setTimeout(() => JSON.parse('{nick":"Matti Meikalainen"}'))),
  },
};

async function breakOnce(name, { kind, set, act, play, draws, wait = 25_000 }) {
  const browser = await chromium.launch({ args: [...GPU_ARGS, "--host-resolver-rules=MAP game.test 127.0.0.1"] });
  try {
    const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
    const reports = [];
    await context.exposeBinding("__reported", (_, body) => reports.push(...(JSON.parse(body).x ?? [])));
    await context.addInitScript(() => {
      const real = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => {
        Promise.resolve(typeof data === "string" ? data : data.text()).then((body) => window.__reported(body));
        return real(url, data);
      };
    });
    const hits = await set(context);
    const page = await context.newPage();
    page.setDefaultTimeout(90_000);
    await suppressDraws(page);
    if (play) await page.addInitScript(fakePointerLock);
    if (draws) await page.addInitScript(() => (window.__e2eDraw = true));
    await page.goto(`http://game.test:${port}/`);
    const title = () => page.evaluate(() => /Create character/.test(document.querySelector("#app")?.innerText ?? "")).catch(() => false);
    for (let i = 0; i < 80 && !reports.length && !(await title()); i++) await sleep(500);
    if (play) {
      for (const pick of ["button:has-text('Create character')", "[data-k=ok]", ".pf-acts [data-k=play]"]) {
        await page.evaluate((el) => el.click(), await page.locator(pick).first().elementHandle());
        await sleep(4000);
      }
    }
    await act?.(page);
    if (play) {
      // the arrival film is skipped by holding Space; it counts drawn frames, which are slow here
      const film = () => page.evaluate(() => /to skip/.test(document.body.innerText));
      await page.keyboard.down("Space");
      for (const end = Date.now() + 90_000; Date.now() < end && (await film()); ) await sleep(1000);
      await page.keyboard.up("Space");
    }
    const found = () => reports.find((r) => r.k === kind);
    for (const end = Date.now() + wait; Date.now() < end && !found(); ) await sleep(500);
    const lines = reports.map((r) => `    ${r.k} ${r.b ?? "(no release)"} ${r.m}${r.p ? ` at ${r.p}` : ""}`);
    let fault = "";
    if (!hits()) fault = "the breakage did not apply";
    else if (kind === null && reports.length) fault = "reported although nothing was broken";
    else if (kind !== null && !found()) fault = `no "${kind}" report`;
    else if (reports.some((r) => r.b !== RELEASE)) fault = "a report does not name the release";
    else if (reports.some((r) => /Matti|Meikalainen/.test(r.m))) fault = "a player's text is in a report";
    return { name, kind, fault, lines };
  } catch (e) {
    return { name, kind, fault: `the run failed: ${String(e.message).split("\n")[0]}`, lines: [] };
  } finally {
    await browser.close();
  }
}

const freePort = () =>
  new Promise((done, fail) => {
    const probe = net.createServer().once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const at = probe.address().port;
      probe.close(() => done(at));
    });
  });

const chosen = Object.entries(BREAKAGES).filter(([name]) => new RegExp(process.argv[2] ?? ".").test(name));
if (!chosen.length) {
  console.log(`break-check: no breakage is called that: ${Object.keys(BREAKAGES).join(", ")}`);
  process.exit(1);
}

const work = mkdtempSync(path.join(tmpdir(), "levi-break-"));
let worker;
const tidy = () => {
  worker?.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
};
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    tidy();
    process.exit(1);
  });

let failed = true;
try {
  console.log(`break-check: building the game as ${RELEASE}`);
  execFileSync("npx", ["vite", "build", "--bypass-lock", "--outDir", path.join(work, "dist")], {
    cwd: game,
    env: { ...process.env, VITE_RELEASE_VERSION: RELEASE },
    stdio: ["ignore", "ignore", "inherit"],
  });
  port = await freePort();
  const local = `http://127.0.0.1:${port}`;
  let said = "";
  worker = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "--local",
      "--port",
      String(port),
      "--ip",
      "127.0.0.1",
      "--assets",
      path.join(work, "dist"),
      "--var",
      "STATS_KEY:local",
      "--persist-to",
      path.join(work, "data"),
    ],
    { cwd: game, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } },
  );
  for (const stream of [worker.stdout, worker.stderr]) stream.on("data", (text) => (said = (said + text).slice(-3000)));
  const up = () =>
    fetch(`${local}/api/health`).then(
      (r) => r.ok,
      () => false,
    );
  for (const end = Date.now() + 60_000; !(await up()); await sleep(300))
    if (Date.now() > end || worker.exitCode !== null) throw new Error(`the server did not start:\n${said}`);

  const results = [];
  const queue = [...chosen];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const result = await breakOnce(...next);
        results.push(result);
        console.log([`${result.fault ? "FAIL" : "PASS"} ${result.name}${result.fault ? `: ${result.fault}` : ""}`, ...result.lines].join("\n"));
      }
    }),
  );
  // the Worker gathers reports for 15 s before it stores them
  await sleep(17_000);
  const stats = await (await fetch(`${local}/api/stats`, { headers: { authorization: "Bearer local" } })).json();
  const kept = new Set(stats.errors.map((e) => e.k));
  const lost = [...new Set(results.filter((r) => !r.fault && r.kind && !kept.has(r.kind)).map((r) => r.kind))];
  if (lost.length) console.log(`FAIL the server did not keep: ${lost.join(", ")}`);
  const bad = results.filter((r) => r.fault).length;
  console.log(`break-check: ${results.length - bad} of ${results.length} as they should be`);
  failed = bad > 0 || lost.length > 0;
} catch (e) {
  console.log(`break-check: FAILED: ${e.message}`);
} finally {
  tidy();
}
process.exit(failed ? 1 : 0);
