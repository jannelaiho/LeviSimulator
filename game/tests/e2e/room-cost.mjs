// Triangles and draw calls of every room, counted in Node without a browser in seconds; see the look skill.
//   node tests/e2e/room-cost.mjs [--style kunta]                                every room, heaviest first
//   node tests/e2e/room-cost.mjs --before origin/main [--after <commit>] [--style kunta]   only the rooms that changed
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { changedRooms, countRooms, unpackCommit } from "../helpers/roomCost.mjs";
import { checkStyle } from "./look-styles.mjs";

const { values: opt } = parseArgs({
  options: { before: { type: "string" }, after: { type: "string" }, style: { type: "string", default: "painted" } },
});
if (opt.after && !opt.before) throw new Error("--after <commit> needs --before <commit>");
checkStyle(opt.style);

const game = path.resolve(import.meta.dirname, "../..");
const n = (x) => x.toLocaleString("en-US");
const signed = (x) => (x > 0 ? `+${n(x)}` : n(x));

function table(head, rows) {
  const wide = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  for (const row of [head, ...rows]) console.log(row.map((cell, i) => (i < 2 ? cell.padEnd(wide[i]) : cell.padStart(wide[i]))).join("  "));
}

async function countCommit(commit) {
  const dir = mkdtempSync(path.join(tmpdir(), "room-cost-tree-"));
  try {
    return await countRooms(unpackCommit(path.dirname(game), commit, dir), opt.style);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function count(commit) {
  const { rooms, lacks } = commit ? await countCommit(commit) : await countRooms(game, opt.style);
  if (lacks.length) console.log(`${commit ?? "working tree"} has no files for: ${lacks.join(", ")}`);
  return rooms;
}

const after = await count(opt.after);
if (opt.before) {
  const rows = changedRooms(await count(opt.before), after);
  const change = (r, tier, what) => [n(r.before[tier][what]), n(r.after[tier][what]), signed(r.after[tier][what] - r.before[tier][what])];
  console.log(`${opt.before} -> ${opt.after ?? "working tree"}, ${opt.style}: ${rows.length} of ${after.length} rooms changed`);
  if (rows.length)
    table(
      ["room", "name", "high before", "after", "change", "low before", "after", "change", "draws high", "low"],
      rows.map((r) => [
        r.id,
        r.only ? `${r.name} (${r.only} only)` : r.name,
        ...change(r, "high", "triangles"),
        ...change(r, "low", "triangles"),
        signed(r.after.high.draws - r.before.high.draws),
        signed(r.after.low.draws - r.before.low.draws),
      ]),
    );
} else {
  after.sort((a, b) => b.high.triangles - a.high.triangles);
  table(
    ["room", "name", "kind", "triangles high", "low", "draws high", "low"],
    after.map((r) => [r.id, r.name, r.kind, n(r.high.triangles), n(r.low.triangles), n(r.high.draws), n(r.low.draws)]),
  );
}
