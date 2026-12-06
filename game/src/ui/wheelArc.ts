/**
 * Even spacing for a radial wheel on an ellipse (src/ui/radialWheel.ts, the evenArc option). No DOM:
 * tests/tabwheel-unit.mjs runs it in Node.
 */

/**
 * Parametric angles (radians, 0 = up, clockwise) of the edges between n slots on an ellipse with radii rx, ry, so
 * that every slot gets the same length of the curve: equal parametric steps crowd the slots at the ends of a wide
 * ellipse (a landscape phone) to a sliver. Edge k is before slot k; edge n is edge 0 plus a full turn. Slot 0 is
 * centred at the top.
 */
export function arcEdges(n: number, rx: number, ry: number, steps = 720): number[] {
  const out: number[] = [];
  if (n <= 0) return out;
  // cumulative length along the curve from the top, sampled
  const cum = new Float64Array(steps + 1);
  for (let i = 1; i <= steps; i++) {
    const a = ((i - 0.5) / steps) * Math.PI * 2;
    cum[i] = cum[i - 1] + Math.hypot(rx * Math.cos(a), ry * Math.sin(a)) * ((Math.PI * 2) / steps);
  }
  const total = cum[steps];
  const at = (len: number): number => {
    // len may be negative (the edge before slot 0) or past the end: wrap into [0, total)
    const turns = Math.floor(len / total);
    const l = len - turns * total;
    let lo = 0,
      hi = steps;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= l) lo = mid;
      else hi = mid;
    }
    const f = (l - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return ((lo + f) / steps) * Math.PI * 2 + turns * Math.PI * 2;
  };
  for (let k = 0; k <= n; k++) out.push(at(((k - 0.5) / n) * total));
  return out;
}

/** The slot whose edges hold parametric angle a (any turn), given arcEdges' list. */
export function slotAtEdges(edges: readonly number[], a: number): number {
  const n = edges.length - 1;
  if (n <= 0) return -1;
  const turn = Math.PI * 2;
  let x = a;
  while (x < edges[0]) x += turn;
  while (x >= edges[0] + turn) x -= turn;
  for (let k = 0; k < n; k++) if (x < edges[k + 1]) return k;
  return n - 1;
}
