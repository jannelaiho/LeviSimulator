const TURN_FRAMES = 10;
const WARM_PAIRS = 60;
const RESAMPLES = 2000;
// equal sides came out up to 1.3 % apart in four runs
const EQUAL_PCT = 2;
// with 10 pairs a round, equal sides came out 3.6 % apart
const ENOUGH_PAIRS = 60;

/** How many frames both sides play together in one round. */
export const playedFrames = (pairs) => 2 * (WARM_PAIRS + pairs) * TURN_FRAMES;

/** Each side goes first every other time, so that a machine getting steadily slower or faster treats both alike. */
export const turnOrder = (pair) => (pair % 2 ? ["before", "after"] : ["after", "before"]);

const total = (pairs, side, what) => pairs.reduce((sum, pair) => sum + pair[side][what], 0);
const change = (pairs) => (total(pairs, "after", "ms") / total(pairs, "before", "ms") - 1) * 100;

// always the same row of numbers: one measurement must not give two answers
function dice() {
  let state = 1;
  return (n) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
}

const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;

function verdictOf(rounds, changePct, [low, high]) {
  if (rounds.some((pairs) => pairs.length < ENOUGH_PAIRS)) return `too few turns to tell, give --turns ${ENOUGH_PAIRS} or more`;
  if (Math.abs(changePct) < EQUAL_PCT || (low <= 0 && high >= 0)) return "no difference this can tell";
  return `after is ${changePct > 0 ? "slower" : "faster"}`;
}

/**
 * The answer of all rounds, each a list of pairs of turns { after: { ms, calls, triangles }, before: … }. `changePct` is
 * how much more script time `after` takes; `range` is where it would fall with other pairs of turns (19 times out of 20),
 * widened by how far the rounds lie apart: freshly opened pages differ too.
 */
export function combineRounds(rounds) {
  const roll = dice();
  const pick = (pairs) => pairs.map(() => pairs[roll(pairs.length)]);
  const again = Array.from({ length: RESAMPLES }, () => mean(rounds.map((pairs) => change(pick(pairs))))).sort((a, b) => a - b);
  const perRound = rounds.map(change);
  const changePct = mean(perRound);
  const apart = (Math.max(...perRound) - Math.min(...perRound)) / 2;
  const range = [
    changePct - Math.hypot(changePct - again[Math.floor(RESAMPLES * 0.025)], apart),
    changePct + Math.hypot(again[Math.ceil(RESAMPLES * 0.975) - 1] - changePct, apart),
  ];
  const all = rounds.flat();
  const perFrame = (side, what) => total(all, side, what) / all.length / TURN_FRAMES;
  const cost = (side) => ({
    ms: +perFrame(side, "ms").toFixed(3),
    calls: Math.round(perFrame(side, "calls")),
    triangles: Math.round(perFrame(side, "triangles")),
  });
  const pct = (v) => +v.toFixed(1);
  return {
    framesEach: all.length * TURN_FRAMES,
    after: cost("after"),
    before: cost("before"),
    changePct: pct(changePct),
    range: range.map(pct),
    perRoundPct: perRound.map(pct),
    verdict: verdictOf(rounds, changePct, range),
  };
}

/**
 * Runs the real render path with the GL draw calls turned into no-ops, so the CPU time is the game's JS plus three's
 * traversal and state setup, not rasterisation (which software WebGL would drown it in). `__drawAgain` ends it.
 */
export function leaveOutDraws(page) {
  return page.evaluate(() => {
    const gl = window.__levi.renderer.getContext();
    const kept = {};
    for (const k of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced", "drawRangeElements"]) {
      kept[k] = gl[k];
      gl[k] = () => {};
    }
    const several = gl.getExtension("WEBGL_multi_draw");
    if (several) several.multiDrawElementsWEBGL = () => {};
    window.__drawAgain = () => {
      if (several) delete several.multiDrawElementsWEBGL;
      for (const k in kept) gl[k] = kept[k];
      if ("__e2eDraw" in window) window.__e2eDraw = 0;
    };
    if ("__e2eDraw" in window) window.__e2eDraw = Number.POSITIVE_INFINITY;
  });
}

// what loading left behind would otherwise be cleared away in the middle of somebody's turn
async function clearGarbage(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.detach();
}

function takeTurn(page, name, side) {
  return page.evaluate(
    async ({ name, on, frames }) => {
      if (name) window[name] = on;
      const seed = window.__seed;
      const { render } = window.__levi.renderer.info;
      const seen = { ms: 0, calls: 0, triangles: 0 };
      const from = seed.busyMs;
      let left = frames;
      const count = () => {
        seen.calls += render.calls;
        seen.triangles += render.triangles;
        if (--left) requestAnimationFrame(count);
      };
      requestAnimationFrame(count);
      await seed.run(frames);
      seen.ms = seed.busyMs - from;
      return seen;
    },
    { name, on: side === "after", frames: TURN_FRAMES },
  );
}

/** Seeded pages `sides.after` and `sides.before` run by turns; with a `name` they are one page, where window[name] is true for `after`. */
export async function measureInTurns(sides, { pairs, name = null }) {
  const pages = new Set(Object.values(sides));
  for (const page of pages) {
    await leaveOutDraws(page);
    await clearGarbage(page);
  }
  const measured = [];
  for (let n = 0; n < WARM_PAIRS + pairs; n++) {
    const pair = {};
    for (const side of turnOrder(n)) pair[side] = await takeTurn(sides[side], name, side);
    if (n >= WARM_PAIRS) measured.push(pair);
  }
  for (const page of pages) await page.evaluate(() => window.__drawAgain());
  return measured;
}
