/**
 * The order of the toast line (hud.ts): ordinary lines go ahead of lesser ones (`after`: standing tips, notices,
 * how-tos), and lesser lines wait while something covers the middle of the screen (the phone, a choice wheel) while
 * ordinary lines keep passing them.
 */
export interface Queued {
  after?: boolean;
}

export function joinAt(queue: readonly Queued[], t: Queued): number {
  if (t.after) return queue.length;
  const i = queue.findIndex((q) => q.after);
  return i < 0 ? queue.length : i;
}

export function backAt(queue: readonly Queued[]): number {
  const i = queue.findIndex((q) => q.after);
  return i < 0 ? queue.length : i;
}

export function nextAt(queue: readonly Queued[], lesserWait: boolean): number {
  if (!lesserWait) return queue.length ? 0 : -1;
  return queue.findIndex((q) => !q.after);
}
