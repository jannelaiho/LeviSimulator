const LONGEST_S = 0.1;

/** A frame's `now` is when the browser began it, which can be before the `performance.now()` that `last` was set from. */
export const frameSeconds = (now: number, last: number): number => Math.min(LONGEST_S, Math.max(0, (now - last) / 1000));
