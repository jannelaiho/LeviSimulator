/**
 * (scores) The one place game systems report a competitive result ("I skied 87 km/h", "I shot a 310 kg moose").
 * Systems call reportScore(); the leaderboard system (src/scores) listens with onScore() and decides what is a
 * personal best, what goes to the server, and what to show. Reporting is always safe and cheap: no listener, no effect.
 *
 * `board` must be an id from BOARDS in ./boards.ts. `value` is in that board's unit. `detail` is a short free text
 * shown next to the entry (e.g. the animal, the piste name, the tour).
 */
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
