// Starts every feature file and runs a few frames. The stand-ins answer every question with yes, so this finds crashes, not wrong rules.
import { globSync, readFileSync } from "node:fs";
import { mountFeature } from "./helpers/featureCtx.mjs";
import { buildStage, bundleFeatures, installPage } from "./helpers/featureStage.mjs";

const FRAME_S = 0.1;
const FRAMES = 25;
const LONGEST_TIMER_MS = 3600_000;
const SLOW_TIMER_RUNS = 1000;

const page = installPage();
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let faults = new Map();
let doing = "";
let sourceOf = () => "";
const fault = (e) => {
  const text = `${e?.message ?? e} (${sourceOf(e)})`;
  if (!faults.has(text)) faults.set(text, new Set());
  faults.get(text).add(doing);
};
const attempt = (fn, arg) => {
  try {
    return fn(arg);
  } catch (e) {
    fault(e);
  }
};
const chunksLoaded = () => new Promise((done) => setImmediate(done));

process.on("unhandledRejection", fault);
// a feature that catches its own fault and goes on logs the error
for (const level of ["warn", "error"]) console[level] = (...args) => args.filter((a) => a instanceof Error).forEach(fault);
console.info = () => {};

async function start(feature, newStage, M) {
  faults = new Map();
  const { state, own, scenes, pos } = newStage();
  const hooks = { frame: [], tick: [], ask: [], dispose: [] };
  const ask = (fn) => hooks.ask.push(fn);
  Object.assign(own, {
    onFrame: (_phase, fn) => hooks.frame.push(fn),
    onTick: (_phase, fn) => hooks.tick.push(fn),
    onPromptOverride: ask,
    onPromptNote: ask,
    onPisteName: ask,
    onWorldLive: ask,
    onDispose: (fn) => hooks.dispose.push(fn),
  });
  doing = "at the start";
  attempt(() => mountFeature(feature, state, { own }));
  await chunksLoaded();
  const offered = () => ["E", "Q", "C"].flatMap((key) => attempt(() => M.available(key, state)) ?? []).map((offer) => offer.a);
  const ran = new Set();
  let clock = 0;
  const input = { forward: 1, right: 0, run: false, jump: false, camYaw: 0 };
  for (const [name, enter] of Object.entries(scenes)) {
    doing = name;
    const over = enter();
    for (let i = 0; i < FRAMES; i++) {
      clock += FRAME_S;
      state.time += FRAME_S * M.TIME_SCALE;
      page.pass(FRAME_S * 1000, attempt);
      if (!over) for (const fn of hooks.tick) attempt(fn, { dt: FRAME_S, state, input });
      const frame = { dt: FRAME_S, clock, state, pos, playing: true, paused: false, active: true, bg: false, ...over };
      for (const fn of hooks.frame) attempt(fn, frame);
      for (const fn of hooks.ask) attempt(fn, state);
      for (const a of offered()) for (const ask of [a.at, a.holdLabel]) if (ask) attempt(ask.bind(a), state);
    }
    for (const a of own.playing() ? offered() : []) {
      if (ran.has(a)) continue;
      ran.add(a);
      doing = `${name}, doing ${a.id}`;
      for (const act of ["pressed", "run", "hold", "release"]) attempt(() => a[act]?.(state, own.commands));
    }
    await chunksLoaded();
  }
  doing = "in a slow timer";
  const jumpedFrom = performance.now();
  const timeBefore = state.time;
  const moveGameClock = () => (state.time = timeBefore + ((performance.now() - jumpedFrom) / 1000) * M.TIME_SCALE);
  const attemptThen = (fn, arg) => {
    moveGameClock();
    attempt(fn, arg);
  };
  page.pass(LONGEST_TIMER_MS, attemptThen, SLOW_TIMER_RUNS);
  moveGameClock();
  await chunksLoaded();
  doing = "when taken away";
  for (const fn of hooks.dispose) attempt(fn);
  page.clear();
  M.registered.length = 0;
  return [...faults].map(([text, when]) => `${[...when].join(", ")}: ${text}`);
}

const lateFileIds = globSync("{src,../places/levi/content}/**/*.late.feature.ts", { cwd: new URL("..", import.meta.url).pathname })
  .filter((f) => !f.includes("emptyContent"))
  .flatMap((f) => [...readFileSync(new URL(`../${f}`, import.meta.url), "utf8").matchAll(/defineFeature\(\s*"(\w+)"/g)].map((m) => m[1]))
  .sort();

for (const style of ["painted", "kunta"]) {
  const game = await bundleFeatures(style);
  sourceOf = game.sourceOf;
  const { M } = game;
  const newStage = buildStage(M);
  const all = [...M.FEATURES, ...M.LATE_FEATURES];
  const on = all.filter((f) => f.mount);
  const lateIds = M.LATE_FEATURES.map((f) => f.id).sort();
  const atOnce = new Set(M.FEATURES.map((f) => f.id));
  ok(lateFileIds.join() === lateIds.join(), `the features in *.late.feature.ts files are the ones that load after the title: ${lateIds.join(", ")} (${style})`);
  ok(!lateIds.some((id) => atOnce.has(id)), `none of them also loads at once (${style})`);
  for (const f of on) {
    const found = await start(f, newStage, M);
    ok(!found.length, `${f.id} starts and runs (${style})${found.map((t) => `\n       ${t}`).join("")}`);
  }
  ok(
    on.length > 100,
    `the features were found: ${on.length} on, ${M.LATE_FEATURES.length} of them after the title, ${all.length - on.length} switched off (${style})`,
  );
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
