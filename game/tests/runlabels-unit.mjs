import fs from "node:fs";
import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { runLabel } from "./src/world/runLabels.ts"; export { servedPistes, realSignLabels } from "./src/world/realSigns.ts"; export { buildMapData } from "./src/maps/mapData.ts";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const f = JSON.parse(fs.readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const byId = new Map(f.pistes.map((p) => [p.id, p]));
let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

const runSegs = new Set(f.runs.flatMap((r) => r.segments));
check(
  f.runs.every((r) => r.segments.every((id) => M.runLabel(f, byId.get(id))?.ref)),
  "every run segment has a run label",
);
const first = f.runs.find((r) => r.segments.length > 1);
const lab = M.runLabel(f, byId.get(first.segments[0]));
check(lab.ref === first.ref && lab.difficulty === first.difficulty, "label carries the run ref and difficulty");
const stray = f.pistes.filter((p) => !runSegs.has(p.id));
check(
  stray.every((p) => M.runLabel(f, p) === null),
  "connectors, range refs and unlisted pistes get no label",
);
check(M.runLabel({}, f.pistes[0]) === null, "no runs list gives no label");

const labels = M.realSignLabels(f, [0, 0]);
const refs = new Set(f.runs.map((r) => r.ref));
check(labels.pistes.length > 0 && labels.pistes.every((s) => refs.has(s.ref)), "slope signs show only real run refs");
check(
  labels.pistes.every((s) => !s.ref.includes("-") && !s.ref.includes(";")),
  "no range or joined refs on signs",
);

const map = M.buildMapData(f, 2000);
const pisteLabels = map.labels.filter((l) => l.kind === "piste");
check(pisteLabels.length > 0 && pisteLabels.every((l) => refs.has(l.text)), "map piste labels are run refs");
const diffOf = new Map(f.runs.map((r) => [r.ref, r.difficulty]));
check(
  pisteLabels.every((l) => l.diff === diffOf.get(l.text)),
  "map label colour follows the run difficulty",
);
process.exit(fails ? 1 : 0);
