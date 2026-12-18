export interface ScoreReport {
  board: string;
  value: number;
  detail?: string;
}
type Listener = (r: ScoreReport) => void;
const listeners = new Set<Listener>();

export function reportScore(board: string, value: number, detail?: string): void {
  if (!Number.isFinite(value)) return;
  for (const l of listeners) {
    try {
      l({ board, value, detail });
    } catch {
      // a broken listener must never break the game system that reported
    }
  }
}

export function onScore(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
