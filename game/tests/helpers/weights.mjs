/** What is counted. `room` is what a new limit leaves above the count, `noise` how far two runs of one build lie apart, both as a share. */
export const KINDS = {
  draws: { says: "draw calls a frame", room: 0.06, noise: 0.002 },
  triangles: { says: "triangles a frame", room: 0.06, noise: 0.002 },
  objects: { says: "KB of new objects a frame", room: 0.15, noise: 0.12 },
  textures: { says: "MB of textures held", room: 0.06, noise: 0.005 },
  shapes: { says: "MB of shapes held", room: 0.06, noise: 0.005 },
  download: { says: "KB downloaded", room: 0.03, noise: 0.002 },
};
const LEAST_ROOM = 5;
// a drive on a busy machine differs by a few draw calls between equal runs, where every other scene repeats exactly
const DRIVING_NOISE = 0.02;

const kindOf = (name) => {
  const kind = KINDS[name.split(" ").at(-1)];
  if (!kind) throw new Error(`"${name}" does not end in one of ${Object.keys(KINDS).join(", ")}`);
  return kind;
};

/** The limit to write for a count: its room added, rounded up to three figures. */
export function limitFor(name, count) {
  const wanted = Math.max(count * (1 + kindOf(name).room), count + LEAST_ROOM);
  const step = 10 ** Math.max(0, Math.floor(Math.log10(wanted)) - 2);
  return Math.ceil(wanted / step) * step;
}

/** Names that have a limit but no count, or a count but no limit: neither would be watched. */
export function unwatched(limits, counts) {
  return [
    ...Object.keys(counts)
      .filter((name) => !(limits[name] > 0))
      .map((name) => `"${name}" is counted but has no limit`),
    ...Object.keys(limits)
      .filter((name) => !Number.isFinite(counts[name]))
      .map((name) => `"${name}" has a limit but was not counted`),
  ];
}

export const over = (limits, counts) => Object.keys(limits).filter((name) => counts[name] > limits[name]);

const noiseOf = (name) => Math.max(kindOf(name).noise, name.includes("driving") ? DRIVING_NOISE : 0);

/** Of the names over their limit, those that this change made heavier than main. The others were over before it. */
export const heavier = (names, counts, main) => names.filter((name) => !(counts[name] <= main[name] * (1 + noiseOf(name))));

const SLACK = 0.85;

/** Limits so far above the count that the game could grow a lot unseen, as lines for the limits file. */
export const loose = (limits, counts) =>
  Object.keys(limits)
    .filter((name) => limitFor(name, counts[name]) < limits[name] * SLACK)
    .map((name) => `${JSON.stringify(name)}: ${limitFor(name, counts[name])},`);

const n = (v) => v.toLocaleString("en-US");

export function measured(name, { limits, counts, main }) {
  const before = main ? `, on main ${n(main[name])}` : "";
  return `${name.slice(0, name.lastIndexOf(":"))}: ${n(counts[name])} ${kindOf(name).says}, the limit is ${n(limits[name])}${before}`;
}

/** `text` is the limits file as it stands, one limit to a line. */
export function explain(name, { limits, counts, main, text, file }) {
  const line = text.split("\n").findIndex((l) => l.trim().startsWith(`${JSON.stringify(name)}:`)) + 1;
  return [
    measured(name, { limits, counts, main }),
    `  if the game is worth it, line ${line} of ${file} becomes  ${JSON.stringify(name)}: ${limitFor(name, counts[name])},  and the pull request says why`,
  ].join("\n");
}

/** Why a count broke off, on one line: `late` says that the time ran out, `errors` are those of the page. Empty when neither explains it. */
export function whyBroken({ errors, late }) {
  const threw = errors.length ? `the game threw errors, so it cannot be weighed: ${[...new Set(errors)].slice(0, 5).join("; ")}` : "";
  return [late, threw]
    .filter(Boolean)
    .join("; ")
    .replace(/\s*\n\s*/g, " ");
}

export function table(limits, counts) {
  const rows = Object.entries(counts).map(([name, count]) => [name, n(count), n(limits[name] ?? 0), `${Math.round((100 * count) / limits[name])}%`]);
  const all = [["count", "now", "limit", "used"], ...rows];
  const wide = all[0].map((_, i) => Math.max(...all.map((r) => r[i].length)));
  return all.map((r) => r.map((cell, i) => (i ? cell.padStart(wide[i]) : cell.padEnd(wide[i]))).join("  ")).join("\n");
}

const COUNTED =
  /^(game\/(src|public)\/|game\/(index\.html|package-lock\.json|[^/]+\.ts)$|places\/levi\/|game\/tests\/weight-limits\.json$|game\/tests\/e2e\/weight\.mjs$|game\/tests\/helpers\/(weights|packed)\.mjs$|game\/tests\/e2e\/helpers\/(gpuHeld|holdDraws|seededPage|seededTrip|shaderWatch|softwareOnly|venueStop)\.mjs$)/;

/** Whether a changed file can change a count. */
export const canWeigh = (file) => COUNTED.test(file) && !/\.(md|html)$/.test(file.replace("game/index.html", ""));
