const SHORTEST_S = 2;

/** Asked every frame, tells how many seconds the page has just stood still, as on a locked phone, or 0. */
export function newStoodStill(now: () => number = Date.now): () => number {
  let last = now();
  return () => {
    const t = now();
    const secs = (t - last) / 1000;
    last = t;
    return secs > SHORTEST_S ? secs : 0;
  };
}
