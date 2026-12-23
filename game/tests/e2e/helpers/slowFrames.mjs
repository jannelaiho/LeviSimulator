import { sampleTimes } from "./featureCosts.mjs";

const CLOCK_MARK = "markProfileClock";
const NOT_SCRIPT = /^\((idle|program|root)\)$/;
const FUNCTIONS_SHOWN = 12;

export const placeOf = ({ functionName, url, lineNumber }) => `${functionName || "(anonymous)"}${url ? ` ${url.split("/").pop()}:${lineNumber + 1}` : ""}`;

/** Runs in the page once the profile has started: the profile then shows at which of its own moments the page's clock said this. */
export function markProfileClock() {
  const now = window.__seed?.realNow ?? (() => performance.now());
  const at = now();
  while (now() - at < 20);
  return at;
}

const sampledAt = ({ startTime, timeDeltas }) => {
  let at = startTime;
  return timeDeltas.map((delta) => (at += delta));
};

function markNodes({ nodes }) {
  const children = new Map(nodes.map((n) => [n.id, n.children ?? []]));
  const marks = nodes.filter((n) => n.callFrame.functionName === CLOCK_MARK).map((n) => n.id);
  // a list that grows while it is walked
  for (const id of marks) marks.push(...children.get(id));
  return new Set(marks);
}

/** The profile without the time the mark itself took, which is not the game's. */
export function withoutMark(profile) {
  const marks = markNodes(profile);
  const root = profile.nodes[0].id;
  return { ...profile, samples: profile.samples.map((id) => (marks.has(id) ? root : id)) };
}

/** The page's times `starts` (ms) on the clock of the profile (µs), without those after its end; `mark` is what `markProfileClock` answered. */
export function onProfileClock(profile, mark, starts) {
  const marks = markNodes(profile);
  const first = profile.samples.findIndex((id) => marks.has(id));
  if (first < 0) throw new Error("the profile does not show the mark that ties it to the page's clock");
  const from = sampledAt(profile)[first] - mark * 1000;
  return starts.map((ms) => ms * 1000 + from).filter((at) => at <= profile.endTime);
}

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/**
 * The script time of every frame, from one of `starts` (µs, on the profile's clock) to the next, with timers and garbage
 * collection between them. The functions of a slow frame are those that took longer than in the middle one of the drawn
 * frames, each with everything it called: under an open menu, phone or map the game draws only some frames and does next
 * to nothing in the others. `drew[i]` says if it drew between the start before `starts[i]` and that one.
 */
export function slowFrames({ profile, starts, drew, top }) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map(profile.nodes.flatMap((n) => (n.children ?? []).map((c) => [c, n.id])));
  const names = new Map();
  const stackOf = (id) => {
    if (!names.has(id)) {
      const stack = [];
      for (let n = id; n !== undefined; n = parent.get(n)) {
        const { callFrame } = nodes.get(n);
        if (!NOT_SCRIPT.test(callFrame.functionName)) stack.unshift(placeOf(callFrame));
      }
      names.set(id, new Set(stack));
    }
    return names.get(id);
  };

  const spent = sampleTimes(profile);
  const at = sampledAt(profile);
  const frames = starts.slice(1).map((_, i) => ({ start: starts[i], drawn: drew[i + 1], ms: 0, gc: 0, functions: new Map() }));
  let f = 0;
  for (const [i, id] of profile.samples.entries()) {
    while (f < frames.length && at[i] >= starts[f + 1]) f++;
    if (f === frames.length) break;
    const { functionName } = nodes.get(id).callFrame;
    if (at[i] < starts[f] || NOT_SCRIPT.test(functionName)) continue;
    const frame = frames[f];
    frame.ms += spent[i];
    if (functionName === "(garbage collector)") frame.gc += spent[i];
    for (const name of stackOf(id)) frame.functions.set(name, (frame.functions.get(name) ?? 0) + spent[i]);
  }
  if (!frames.length) throw new Error("no whole frame was recorded: give --profile more seconds");

  const drawn = frames.filter((frame) => frame.drawn);
  if (!drawn.length) throw new Error("the game drew no frame to compare the slow ones with");
  const usual = new Map();
  const usually = (name) => {
    if (!usual.has(name)) usual.set(name, median(drawn.map((frame) => frame.functions.get(name) ?? 0)));
    return usual.get(name);
  };
  const r = (v) => +v.toFixed(1);
  const all = frames.map((frame) => frame.ms);
  return {
    frames: frames.length,
    drawn: drawn.length,
    medianMs: r(median(drawn.map((frame) => frame.ms))),
    over25: all.filter((ms) => ms > 25).length,
    over50: all.filter((ms) => ms > 50).length,
    slowest: frames
      .map((frame, i) => ({ ...frame, frame: i }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, top)
      .map(({ frame, start, ms, gc, functions }) => ({
        frame,
        atSec: +((start - starts[0]) / 1e6).toFixed(2),
        ms: r(ms),
        gcMs: r(gc),
        functions: [...functions]
          .map(([fn, took]) => ({ fn, ms: r(took), usualMs: r(usually(fn)), more: took - usually(fn) }))
          .filter(({ more }) => more >= 0.5)
          .sort((a, b) => b.more - a.more)
          .slice(0, FUNCTIONS_SHOWN)
          .map(({ fn, ms, usualMs }) => ({ fn, ms, usualMs })),
      })),
  };
}
