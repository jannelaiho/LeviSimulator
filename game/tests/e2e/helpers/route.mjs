// Runs in the page: play.mjs sends it as source, so it may use nothing from this module's scope.
/**
 * The shortest walk from `from` to within `stop` metres of `to`, as [x, z] points after the start.
 * `free(x, z)` says whether a player fits there. Nothing free within `stop`: goes to the nearest place that can be
 * reached, and `short` says how far from `to` that is. `points` is null when no step can be taken at all.
 */
export function planRoute({ from, to, free, cell = 1.5, pad = 60, stop = 1.2, limit = 400_000 }) {
  const [sx, sz] = from;
  const [tx, tz] = to;
  // the grid is laid from the start, so cell (0, 0) is where the player stands
  const minA = Math.floor((Math.min(0, tx - sx) - pad) / cell);
  const minB = Math.floor((Math.min(0, tz - sz) - pad) / cell);
  const width = Math.ceil((Math.max(0, tx - sx) + pad) / cell) - minA + 1;
  const height = Math.ceil((Math.max(0, tz - sz) + pad) / cell) - minB + 1;
  const size = width * height;
  if (size > 4_000_000) throw new Error(`planRoute: ${Math.round(Math.hypot(tx - sx, tz - sz))} m is too far to plan at once`);
  const xOf = (k) => sx + ((k % width) + minA) * cell;
  const zOf = (k) => sz + (Math.floor(k / width) + minB) * cell;
  const left = (k) => Math.hypot(xOf(k) - tx, zOf(k) - tz);
  const known = new Int8Array(size);
  const open = (k) => {
    if (!known[k]) known[k] = free(xOf(k), zOf(k)) ? 1 : -1;
    return known[k] > 0;
  };
  const cost = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(size).fill(-1);
  const heap = [];
  const push = (entry) => {
    let i = heap.push(entry) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent][0] <= heap[i][0]) break;
      [heap[i], heap[parent]] = [heap[parent], heap[i]];
      i = parent;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let child = 2 * i + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
        if (heap[i][0] <= heap[child][0]) break;
        [heap[i], heap[child]] = [heap[child], heap[i]];
        i = child;
      }
    }
    return top;
  };
  const start = -minB * width - minA;
  cost[start] = 0;
  push([left(start), start, 0]);
  let best = start;
  for (let n = 0; heap.length && n < limit; n++) {
    const [, k, at] = pop();
    if (at > cost[k]) continue;
    if (left(k) < left(best)) best = k;
    if (left(k) <= stop) break;
    const a = k % width;
    const b = Math.floor(k / width);
    for (let da = -1; da <= 1; da++) {
      for (let db = -1; db <= 1; db++) {
        if ((!da && !db) || a + da < 0 || a + da >= width || b + db < 0 || b + db >= height) continue;
        const next = k + db * width + da;
        if (!open(next) || (da && db && (!open(k + da) || !open(k + db * width)))) continue;
        const total = at + Math.hypot(da, db) * cell;
        if (total >= cost[next]) continue;
        cost[next] = total;
        cameFrom[next] = k;
        push([total + left(next), next, total]);
      }
    }
  }
  const short = left(best) <= stop ? 0 : left(best);
  if (best === start) return { points: short ? null : [[tx, tz]], short };
  const points = [];
  for (let k = best; k !== start; k = cameFrom[k]) points.push([xOf(k), zOf(k)]);
  points.reverse();
  if (!short) points.push([tx, tz]);
  return { points, short };
}
