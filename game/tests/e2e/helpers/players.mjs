// Keeps online players open in one room and runs step files as they are saved: tools/run-e2e.sh --players N (docs/agent-testing-run.md).
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright";
// the runner starts a copy of this file from a folder beside helpers/, hence "../helpers/"
import { helperWatch } from "../helpers/helperWatch.mjs";

// before the helpers load: a static import would load them unseen
const helpers = helperWatch();
const lib = await import("../lib.mjs");
const { firefoxOptions } = await import("../helpers/firefox.mjs");
const { shiftedClock } = await import("../helpers/shiftedClock.mjs");
const { looksOf, pausedLine, phoneContext, sidewaysLater } = await import("../helpers/playerLooks.mjs");
const { soundWarnings } = await import("../helpers/soundLog.mjs");
const { pageFaults, RunStopped, stepLimit, stepRunner, stopWatch } = await import("../helpers/stepResult.mjs");
const { runGroup } = await import("../helpers/runGroup.mjs");
const { guardWrites, isLocal } = await import("../helpers/liveGuard.mjs");
const { openVersions } = await import("../helpers/versions.mjs");

const IDLE_MS = 30 * 60_000;
const STEP_MS = 10 * 60_000;
const WRITTEN_MS = 500;
const CLOSE_MS = 5000;
const dir = path.resolve(process.env.E2E_STEPS);
const versions = process.env.E2E_VERSIONS ? process.env.E2E_VERSIONS.split(",") : [];
const count = versions.length || Number(process.env.E2E_PLAYERS ?? 2);
const engine = { webkit, firefox }[process.env.E2E_ENGINE] ?? chromium;
const DESKTOP = { viewport: { width: 1280, height: 720 } };
const looks = looksOf(process.env.E2E_AS, count, process.env.E2E_PHONE ? "phone" : "desktop");
// with --clock the season follows that clock, where a test run would otherwise switch it off
const season = process.env.LEVI_CLOCK_FILE && !/(^|&)(date|season)=/.test(process.env.E2E_QUERY ?? "") ? "&season=clock" : "";
const query = `&noairport${season}${lib.debugQuery(process.env.E2E_QUERY ?? "")}`;
const stop = path.join(dir, "stop");
const rebuild = path.join(dir, "rebuild");
const game = path.resolve(import.meta.dirname, "../../..");
const dist = process.env.E2E_DIST || path.join(game, "dist");
const shifted = process.env.LEVI_CLOCK_FILE ? shiftedClock(process.env.LEVI_CLOCK_FILE) : null;
const outFile = (name) => path.join(dir, `${name}.out`);
mkdirSync(dir, { recursive: true });

const report = (name, text) => {
  writeFileSync(`${outFile(name)}.part`, `${text}\n`);
  renameSync(`${outFile(name)}.part`, outFile(name));
  console.log(`players: ${name}: ${text}`);
};
const limit = stepLimit(STEP_MS);
const faults = pageFaults();
const stopping = stopWatch(() => existsSync(stop));
const run = (command, args, env) => runGroup(command, args, { cwd: game, env: { ...process.env, ...env } });
const served = () =>
  fetch(`${lib.BASE}/`, { signal: AbortSignal.timeout(5000) })
    .then((r) => r.text())
    .catch(() => "");
// vite must not empty the folder: wrangler dev answers 404 for everything once its assets folder has been removed
const build = async () => {
  // game/dist stays locked; a folder of its own may be built while tools/check.sh builds
  const beside = process.env.E2E_DIST ? ["--bypass-lock"] : [];
  await run(
    "npx",
    ["vite", "build", ...beside, "--outDir", dist, "--emptyOutDir", "false"],
    process.env.E2E_FLAGS ? { VITE_FLAGS: process.env.E2E_FLAGS } : {},
  );
  const index = readFileSync(path.join(dist, "index.html"), "utf8");
  await lib.sleep(2000); // wrangler notices changed files, the Worker's own included, a moment later
  for (const until = Date.now() + 60_000; (await served()) !== index; await lib.sleep(500)) {
    if (Date.now() > until) throw new Error("the Worker does not serve the new build");
  }
};
const stepFiles = () =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".mjs"))
    .sort();

// also when a step or the watchdog kills this process, so nobody waits for a dead run
let mix = null;
process.on("exit", (code) => {
  mix?.kill();
  report("ready", `ended (exit ${code})`);
});
for (const [signal, code] of [
  ["SIGHUP", 129],
  ["SIGINT", 130],
  ["SIGTERM", 143],
])
  process.once(signal, () => process.exit(code));
if (versions.length) {
  const servers = (process.env.E2E_SERVER || versions.at(-1)).split(",");
  mix = openVersions({
    names: [...versions, ...servers],
    here: game,
    base: lib.BASE,
    data: process.env.E2E_DATA,
    log: path.join(dir, "server.log"),
    turn: process.env.E2E_TURN,
  });
  await mix.server(servers[0]);
}
const microphone = process.env.E2E_TURN
  ? ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--auto-select-desktop-capture-source=Entire screen"]
  : [];
const LAUNCH = {
  chromium: () => ({ args: [...lib.GPU_ARGS, ...microphone] }),
  firefox: () => firefoxOptions({ calls: !!process.env.E2E_TURN }),
  webkit: () => ({}),
};
const browser = await engine.launch(await LAUNCH[engine.name()]());
const live = isLocal(lib.BASE) ? null : guardWrites(browser);
try {
  const players = [];
  const join = async ({ screen, style }, version = versions.at(-1)) => {
    const context = await browser.newContext(screen === "desktop" ? DESKTOP : phoneContext(engine.name(), screen));
    await shifted?.install(context);
    const page = lib.watchErrors(await context.newPage());
    if (mix) await mix.front(page, version);
    const who = "ABCD"[players.length] ?? `player ${players.length + 1}`;
    page.on("console", (m) => faults.add(who, m.type(), m.text()));
    page.on("pageerror", (e) => faults.add(who, "pageerror", String(e)));
    players.push(await lib.startQuiet(page, { online: true, query: style ? `${query}&style=${style}` : query }));
    const shown = style && (await page.evaluate(() => document.documentElement.dataset.art ?? "today"));
    if (style && shown !== style) throw new Error(`--as: asked for the style ${style}, the game shows ${shown}`);
    return page;
  };
  const openPhone = async (version, style, screen = "phone") => {
    const others = players.some((page) => !page.isClosed());
    const page = await join({ screen, style }, version);
    // whoever joins far from the others is driven to them by taxi, which would undo a step's teleport
    if (
      others &&
      !(await lib.until(
        page,
        () => !window.__leviNet.arrivePending && !window.__levi.commands.length && window.__levi.state.player.mode !== "drive",
        null,
        60_000,
      ))
    )
      throw new Error("openPhone: the taxi to the others never stopped");
    return page;
  };
  const addresses = new Map();
  const turns = new Map(); // kept until the page is back, for a reload that fails part-way
  const reload = async (pages, whileAway) => {
    for (const page of pages) {
      if (page.url().startsWith("about:")) continue;
      addresses.set(page, page.url());
      const turn = await sidewaysLater(page);
      if (turn) turns.set(page, turn);
    }
    // everyone leaves before anyone returns, or one still connected would take A's place as the keeper
    for (const page of pages) await page.goto("about:blank");
    await whileAway?.();
    const back = [];
    for (const page of pages) {
      await turns.get(page)?.();
      await page.goto(addresses.get(page));
      await lib.resumeGame(page, { online: true });
      if (turns.delete(page)) back.push(page);
    }
    const turned = back.map((page) => "ABCD"[players.indexOf(page)] ?? `player ${players.indexOf(page) + 1}`);
    if (!turned.length) return "";
    const line = `turned upright phones sideways first: ${turned.join(", ")}`;
    console.log(`players: ${line}`);
    return line;
  };
  const clock = (iso, options = {}) => {
    if (!shifted) throw new Error("clock: start the run with --clock to move the server's clock");
    return shifted.set(
      iso,
      players.filter((page) => !page.isClosed()),
      options.reload ? reload : null,
    );
  };
  for (let i = 0; i < count; i++) await stopping.race(join(looks[i], versions[i]));
  lib.check(players.length === count, `${count} players online`);
  const hold = live || process.env.E2E_REAL_HOLD === "1" ? "30 s" : "6 s (30 s with E2E_REAL_HOLD=1)";
  report("ready", `${count} online${mix ? `: ${versions.join(", ")}` : ""}${live ? ` at ${lib.BASE}` : ""}; a dropped place is held ${hold}`);
  const runStep = stepRunner(report, dir);
  const ran = new Map();
  let lastStep = Date.now();
  while (browser.isConnected() && !existsSync(stop) && Date.now() - lastStep < IDLE_MS) {
    if (existsSync(rebuild)) {
      rmSync(rebuild);
      rmSync(outFile("rebuild"), { force: true });
      try {
        if (live) throw new Error("rebuild does not work on the live game");
        if (mix) throw new Error("rebuild does not work with --versions: start a new run");
        const renew = async () => {
          await run("npm", ["run", "typecheck"]);
          await build(); // while the players stay where they are, so a failed build costs nothing
          const open = players.filter((page) => !page.isClosed());
          const turned = await reload(open);
          return [`done, ${open.length} players reloaded`, turned].filter(Boolean).join("; ");
        };
        report("rebuild", await stopping.race(renew()));
      } catch (e) {
        if (e instanceof RunStopped) report("rebuild", e.message);
        else report("rebuild", `ERROR ${e?.stdout ?? ""}${e?.stderr ?? ""}${e?.stack ?? e}`);
      }
      lastStep = Date.now();
    }
    for (const file of stepFiles()) {
      if (existsSync(stop) || existsSync(rebuild)) break;
      const full = path.join(dir, file);
      const written = statSync(full, { throwIfNoEntry: false })?.mtimeMs;
      const linked = lstatSync(full, { throwIfNoEntry: false })?.mtimeMs;
      const at = `${written}-${linked}`; // a link made anew to the same file runs again too
      if (written === undefined || linked === undefined || ran.get(file) === at) continue;
      // still being written, perhaps; the steps after it wait too, so that they run in order
      if (Math.abs(Date.now() - written) < WRITTEN_MS) break;
      ran.set(file, at);
      const name = path.basename(file, ".mjs");
      rmSync(outFile(name), { force: true });
      let before = null;
      let left = null;
      await runStep(
        name,
        () => {
          before = faults.take();
          const play = async () => {
            helpers.reload();
            const { default: step, keep } = await import(`${pathToFileURL(full).href}?at=${at}`);
            if (step === undefined) return "not run: it has no default export, so it is a helper of other steps";
            const again = helpers.renewed();
            const stepLib = again ? { ...lib, play: await import(again) } : lib;
            if (!keep) left = await stepLib.play.clearAll(players);
            const [A, B, C, D] = players;
            return limit.run(name, step({ A, B, C, D, players, browser, lib: stepLib, openPhone, clock, server: mix?.server }));
          };
          return stopping.race(play());
        },
        async () => {
          const pages = stopping.signal.aborted ? [] : [await pausedLine(players), limit.line()];
          return (
            [left, live?.take(), ...pages, helpers.line(), soundWarnings(), before && `LOGGED BEFORE THIS STEP:\n${before}`, faults.take()]
              .filter(Boolean)
              .join("\n") || null
          );
        },
      );
      lastStep = Date.now();
    }
    await lib.sleep(300);
  }
  lib.check(browser.isConnected(), "the browser stayed open to the end");
} catch (e) {
  if (!(e instanceof RunStopped)) await lib.exception(e);
}
if (existsSync(stop))
  setTimeout(() => {
    console.log(`players: the browser did not close within ${CLOSE_MS / 1000} s of the stop`);
    process.exit(0);
  }, CLOSE_MS);
await lib.finish(browser);
