export interface Queued {
  after?: boolean;
}

export function joinAt(queue: readonly Queued[], t: Queued): number {
  if (t.after) return queue.length;
  const i = queue.findIndex((q) => q.after);
  return i < 0 ? queue.length : i;
}

/** Puts a message in line while nothing shows, and takes out the one whose turn it is. */
export function takeTurn<T extends Queued>(queue: T[], t: T, lesserWait: boolean): T | null {
  queue.splice(joinAt(queue, t), 0, t);
  const i = nextAt(queue, lesserWait);
  return i < 0 ? null : queue.splice(i, 1)[0];
}

export function backAt(queue: readonly Queued[]): number {
  const i = queue.findIndex((q) => q.after);
  return i < 0 ? queue.length : i;
}

export function nextAt(queue: readonly Queued[], lesserWait: boolean): number {
  if (!lesserWait) return queue.length ? 0 : -1;
  return queue.findIndex((q) => !q.after);
}
