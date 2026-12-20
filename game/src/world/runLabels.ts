import type { Difficulty, PisteData, RunData, WorldFeatures } from "../types";
import { DIFFICULTY_COLOR } from "../types";

export interface RunLabel {
  ref: string;
  difficulty: Difficulty;
  color: string;
}

const cache = new WeakMap<RunData[], Map<string, RunLabel>>();

function index(runs: RunData[]): Map<string, RunLabel> {
  let m = cache.get(runs);
  if (m) return m;
  m = new Map();
  for (const r of runs) for (const id of r.segments) if (!m.has(id)) m.set(id, { ref: r.ref, difficulty: r.difficulty, color: DIFFICULTY_COLOR[r.difficulty] });
  cache.set(runs, m);
  return m;
}

export const runLabel = (f: Pick<WorldFeatures, "runs">, p: PisteData): RunLabel | null => (f.runs ? (index(f.runs).get(p.id) ?? null) : null);
