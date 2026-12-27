const NUMBERS = [
  { name: "steady", of: (p) => p.steady, digits: 2 },
  { name: "ms a frame", of: (p) => p.cpuMsPerFrame, digits: 2 },
  { name: "draw calls", of: (p) => p.calls, digits: 0 },
  { name: "triangles", of: (p) => p.triangles, digits: 0 },
];

const middle = (sorted) => (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;

function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { middle: middle(sorted), low: sorted[0], high: sorted.at(-1) };
}

function verdict(before, now) {
  const more = now.middle - before.middle;
  const spread = Math.max(before.high - before.low, now.high - now.low);
  if (more === 0 && spread === 0) return "the same";
  if (Math.abs(more) <= spread) return "no difference: smaller than the spread between equal runs";
  return `${more > 0 ? "more" : "less"} than before, by more than the spread`;
}

/** The profiles of a build's runs by stop, from the JSON lines that look.mjs printed: Map(stop -> [profile, …]). */
export function profilesByStop(text) {
  const stops = new Map();
  for (const row of text.split("\n")) {
    if (!row.startsWith("{")) continue;
    const { stop, profile } = JSON.parse(row);
    if (profile) stops.set(stop, [...(stops.get(stop) ?? []), profile]);
  }
  return stops;
}

/** One number of two builds: the middle, lowest and highest of each one's runs, and in words whether they differ. */
export function compareRuns(before, now) {
  const sides = { before: summary(before), now: summary(now) };
  return { ...sides, verdict: verdict(sides.before, sides.now) };
}

/** The whole answer as text, for the lines of all runs of both builds. */
export function comparison(beforeText, nowText, name) {
  const before = profilesByStop(beforeText);
  const now = profilesByStop(nowText);
  if (!now.size || [...before.keys()].join() !== [...now.keys()].join()) throw new Error("the two builds were not measured at the same stops");
  const out = [`before is ${name}, now is this checkout`];
  for (const [stop, profiles] of now) {
    const old = before.get(stop);
    if (old.length !== profiles.length) throw new Error(`${stop}: ${old.length} runs of before, ${profiles.length} of now`);
    out.push("", `${stop}: middle of ${profiles.length} runs each, taken in turn (lowest to highest)`);
    for (const { name: number, of, digits } of NUMBERS) {
      const values = [old.map(of), profiles.map(of)];
      if (values.flat().some((v) => !Number.isFinite(v))) {
        out.push(`  ${number.padEnd(10)}  not known: too little is drawn here to tell the machine's speed`);
        continue;
      }
      const { before: b, now: n, verdict: words } = compareRuns(...values);
      const show = (s) => `${s.middle.toFixed(digits)} (${s.low.toFixed(digits)} to ${s.high.toFixed(digits)})`;
      out.push(`  ${number.padEnd(10)}  before ${show(b)}, now ${show(n)}: ${words}`);
    }
  }
  out.push("", "Go by steady for time: ms a frame also moves with how busy the machine is.");
  return out.join("\n");
}
