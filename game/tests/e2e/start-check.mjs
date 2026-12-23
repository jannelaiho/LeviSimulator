// Starts the built game as a new player would, on its own Worker: into the village, a few steps, a picture, and on again after a reload.
//   npm run build && node tests/e2e/start-check.mjs
//   npm run build && node tests/e2e/start-check.mjs --at https://<name>-levi-simulator.rotsi.workers.dev   the same build where it is deployed
// No debug address and no debug handles: position and money are read from the save the game itself writes.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { servedFile } from "../helpers/servedFile.mjs";
import { GPU_ARGS } from "./lib.mjs";

const game = path.resolve(import.meta.dirname, "../..");
const STEP_MS = 90_000;
const COLOURS_MIN = 40;
const WALK_M = 1;
const WALK_MS = 40_000;
const FRAME_GAP_MS = 250;
const TRY_MS = 240_000;
const ARRIVE_MS = 90_000;

const [option, address, ...rest] = process.argv.slice(2);
if (option !== undefined && (option !== "--at" || rest.length || !/^https?:\/\/[^/]+\/?$/.test(address ?? ""))) {
  console.log("start-check: FAILED: usage: start-check.mjs [--at https://host]");
  process.exit(2);
}
const deployed = address?.replace(/\/$/, "");

if (!existsSync(path.join(game, "dist/index.html"))) {
  console.log("start-check: FAILED: no build in game/dist, run `npm run build` first");
  process.exit(1);
}

// tools/auto-release.sh tells by this text which release the live page is; a branch preview names its branch instead
const first = readFileSync(path.join(game, "dist/index.html"), "utf8").match(/(?<= (?:src|href)=")\/assets\/[^"]+\.js/g) ?? [];
if (!deployed && !first.some((file) => /Unreleased build|Version v\d/.test(readFileSync(path.join(game, "dist", file), "utf8")))) {
  console.log("start-check: FAILED: no script that the page loads at once names the release (audioSettings.ts)");
  process.exit(1);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const freePort = () =>
  new Promise((done, fail) => {
    const probe = net.createServer().once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

let worker;
let said = "";
let base;
let data;
async function startWorker() {
  data = mkdtempSync(path.join(tmpdir(), "levi-start-"));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  said = "";
  worker = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--port", String(port), "--ip", "127.0.0.1", "--persist-to", data], {
    cwd: game,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  for (const stream of [worker.stdout, worker.stderr]) stream.on("data", (text) => (said = (said + text).slice(-3000)));
  await workerAnswers();
}

/** A fresh deploy is not everywhere at once: waits until the address serves this very build. */
async function buildArrives() {
  let last;
  for (const end = Date.now() + ARRIVE_MS; Date.now() < end; await sleep(3000)) {
    last = await fetch(deployed, { signal: AbortSignal.timeout(10_000) }).then(
      async (r) => ((await r.text()).includes(`"${first[0]}"`) ? "" : `${r.status}, a page without ${first[0]}`),
      (e) => e.cause?.message ?? e.message,
    );
    if (!last) return;
  }
  throw new Error(`${deployed} does not serve this build: ${last}`);
}

async function lookAtDeployed() {
  await buildArrives();
  base = deployed;
  const [file, built] = first.map((name) => [name, readFileSync(path.join(game, "dist", name))]).sort((a, b) => b[1].length - a[1].length)[0];
  console.log(`start-check: ${base}${file}, ${built.length} bytes as built`);
  const answers = await servedFile(base + file, built);
  for (const { line } of answers) console.log(`start-check:   ${line}`);
  return answers.filter((a) => !a.good).map((a) => `${file}: ${a.line}`);
}

async function stopWorker() {
  const gone = new Promise((done) => worker.once("exit", done));
  if (worker.exitCode === null && worker.kill("SIGTERM")) await Promise.race([gone, sleep(5000)]);
  try {
    rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  } catch (e) {
    console.log(`start-check: ${data} was left behind: ${e.message}`);
  }
}

for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    worker?.kill("SIGTERM");
    process.exit(1);
  });

async function workerAnswers() {
  for (const end = Date.now() + 60_000; Date.now() < end && worker.exitCode === null; await sleep(300)) {
    if (
      await fetch(`${base}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
  }
  throw new Error("the server did not start");
}

/** The trip as the game keeps it when its page goes away. */
const saved = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
    const key = Object.keys(localStorage).find((k) => /^levisim\.char\..+\.save$/.test(k));
    const save = key && JSON.parse(localStorage[key]);
    if (!save) throw new Error("the trip was not saved");
    return { money: save.stats.money, x: (save.interior ?? save.player).x, z: (save.interior ?? save.player).z };
  });

/** How many different colours the 3D picture has, without the menus and texts over it. */
async function coloursDrawn(page) {
  const png = await page.screenshot({ timeout: STEP_MS, style: "*{visibility:hidden!important}canvas{visibility:visible!important}" });
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const { width, height } = image;
    const flat = new OffscreenCanvas(width, height).getContext("2d");
    flat.drawImage(image, 0, 0);
    const px = flat.getImageData(0, 0, width, height).data;
    const seen = new Set();
    for (let i = 0; i < px.length; i += 4) seen.add(((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3));
    return seen.size;
  }, png.toString("base64"));
}

async function intoTheGame(page) {
  const hud = () => {
    const clock = document.querySelector(".hud-clock");
    return !!clock?.textContent && clock.offsetParent !== null;
  };
  await page.click(".pf-acts [data-k=play]");
  for (const end = Date.now() + STEP_MS; !(await page.evaluate(hud)); ) {
    if (Date.now() > end) throw new Error("the game did not begin after Play");
    // the arrival film is skipped only while the key is held
    await page.keyboard.down("Space");
    await page.waitForFunction(hud, null, { timeout: 5000, polling: 100 }).catch(() => {});
    await page.keyboard.up("Space");
  }
}

async function play() {
  const errors = [];
  let answers = 0;
  const began = Date.now();
  let at = "opening the page";
  const step = (name) => {
    at = name;
    console.log(`start-check: ${Math.round((Date.now() - began) / 1000)} s: ${name}`);
  };
  const browser = await chromium.launch({ args: GPU_ARGS });
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
    page.setDefaultTimeout(STEP_MS);
    // without a graphics card each picture takes so long that clicks would wait for ever between two of them
    await page.addInitScript((gap) => {
      const next = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (draw) => next(() => setTimeout(() => draw(performance.now()), gap));
    }, FRAME_GAP_MS);
    const broken = new Promise((_, fail) => {
      page.on("pageerror", fail);
      page.on("crash", () => fail(new Error("the page crashed")));
    });
    page.on("response", (r) => r.status() >= 400 && errors.push(`${at}: ${r.status()} ${new URL(r.url()).pathname}`));
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`${at}: ${m.text().slice(0, 300)}`));
    page.on("websocket", (socket) => socket.on("framereceived", () => answers++));
    const visit = async () => {
      await page.goto(base);
      await page.waitForSelector(".title.show");
      step("making a character");
      await page.click(".pf-acts [data-k=new]");
      await page.fill("input[data-k=name]", "Tester");
      await page.click("[data-k=ok]");
      step("starting a trip");
      await intoTheGame(page);
      await page.waitForTimeout(3000);
      step("drawing the picture");
      const colours = await coloursDrawn(page);
      if (colours < COLOURS_MIN) errors.push(`${at}: only ${colours} colours, an empty or broken picture`);
      if (!answers) errors.push("the server never answered the game");
      step("reloading");
      const kept = await saved(page);
      // a trip that cannot be read begins anew without a word, with the money every new trip has
      await page.addInitScript((money) => {
        const key = Object.keys(localStorage).find((k) => /^levisim\.char\..+\.save$/.test(k));
        const save = JSON.parse(localStorage[key]);
        save.stats.money = money;
        localStorage[key] = JSON.stringify(save);
      }, kept.money + 111);
      await page.reload();
      await page.waitForSelector(".title.show");
      step("going on with the saved trip");
      await intoTheGame(page);
      const before = await saved(page);
      if (before.money !== kept.money + 111) errors.push(`${at}: the saved ${kept.money + 111} € became ${before.money} €`);
      await page.keyboard.down("KeyW");
      let moved = 0;
      for (const end = Date.now() + WALK_MS; moved < WALK_M && Date.now() < end; ) {
        await page.waitForTimeout(1000);
        const now = await saved(page);
        moved = Math.hypot(now.x - before.x, now.z - before.z);
      }
      await page.keyboard.up("KeyW");
      if (moved < WALK_M) errors.push(`${at}: W moved the player only ${moved.toFixed(2)} m`);
      console.log(`start-check: ${colours} colours, ${answers} messages from the server, walked ${moved.toFixed(1)} m`);
    };
    try {
      const late = sleep(TRY_MS).then(() => Promise.reject(new Error(`still not done after ${TRY_MS / 1000} s`)));
      await Promise.race([broken, visit(), late]);
    } catch (e) {
      errors.push(`${at}: ${e.message.split("\n")[0]}`);
    }
  } finally {
    await browser.close();
  }
  return [...new Set(errors)];
}

async function attempt() {
  if (deployed) {
    try {
      return [...(await lookAtDeployed()), ...(await play())];
    } catch (e) {
      return [e.message.split("\n")[0]];
    }
  }
  try {
    await startWorker();
    return await play();
  } catch (e) {
    return [e.message.split("\n")[0]];
  } finally {
    await stopWorker();
  }
}

let errors = await attempt();
if (errors.length) {
  for (const e of errors) console.log(`start-check: first try: ${e}`);
  if (!deployed) console.log(`start-check: the server said:\n${said}`);
  errors = await attempt();
  if (!errors.length && process.env.GITHUB_ACTIONS) console.log("::warning::The built game started only on the second try; the log says what failed first");
}
for (const e of errors) console.log(`start-check: FAILED: ${e}`);
if (!errors.length) console.log("start-check: OK");
else if (!deployed) console.log(`start-check: the server said:\n${said}`);
process.exit(errors.length ? 1 : 0);
