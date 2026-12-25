import { outlineOf, pushOutline, type Solid } from "../sim/vehicleOutline";

export interface GroomLine {
  /** x, z every 4 m from the bottom of the run */
  pts: Float32Array;
  from: number;
  to: number;
}

const CAT = outlineOf("snowcat", "");
const NODE_M = 4;
const STEP_M = 1;
const SIDE = 10;
const WAYS = SIDE * 2 + 1;
const TURN = 2;
const AROUND = 10;
const SHUT = 1000;
const PROBE = { x: 0, z: 0, yaw: 0 };

/** The way a piste machine takes down a run: `lane` metres beside its middle, and round whatever stands there. */
export function groomLine(run: { pts: ArrayLike<number>; n: number }, lane: number, solid: Solid): GroomLine {
  const { n } = run,
    mid = run.pts;
  const across = (i: number): [number, number] => {
    const a = Math.max(0, i - 1) * 2,
      b = Math.min(n - 1, i + 1) * 2;
    const dx = mid[b] - mid[a],
      dz = mid[b + 1] - mid[a + 1],
      l = Math.hypot(dx, dz) || 1;
    return [-dz / l, dx / l];
  };
  const shut = (i: number, off: number): boolean => {
    const [rx, rz] = across(i);
    PROBE.x = mid[i * 2] + rx * off;
    PROBE.z = mid[i * 2 + 1] + rz * off;
    PROBE.yaw = Math.atan2(rz, -rx);
    return pushOutline(PROBE, CAT, solid);
  };
  const near = new Uint8Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    if (!shut(i, lane)) continue;
    any = true;
    near.fill(1, Math.max(0, i - AROUND), Math.min(n, i + AROUND + 1));
  }
  const offs = new Float32Array(n).fill(lane);
  let from = 0,
    to = n - 1;
  if (any) {
    const offAt = (w: number) => lane + (w - SIDE) * STEP_M;
    const cost = new Float64Array(n * WAYS),
      back = new Int8Array(n * WAYS);
    for (let i = 0; i < n; i++)
      for (let w = 0; w < WAYS; w++) {
        const own = near[i] ? Math.abs(w - SIDE) * 0.2 + (shut(i, offAt(w)) ? SHUT : 0) : w === SIDE ? 0 : SHUT * SHUT;
        let best = i ? Infinity : 0;
        for (let d = -TURN; i && d <= TURN; d++) {
          const q = w + d;
          if (q < 0 || q >= WAYS) continue;
          const c = cost[(i - 1) * WAYS + q] + d * d * 0.5;
          if (c < best) {
            best = c;
            back[i * WAYS + w] = d;
          }
        }
        cost[i * WAYS + w] = best + own;
      }
    let w = 0;
    for (let q = 1; q < WAYS; q++) if (cost[(n - 1) * WAYS + q] < cost[(n - 1) * WAYS + w]) w = q;
    for (let i = n - 1; i >= 0; i--) {
      offs[i] = offAt(w);
      w += back[i * WAYS + w];
    }
    // where nothing fits it stays on the longest open stretch
    let start = 0,
      long = 0;
    for (let i = 0; i <= n; i++) {
      if (i < n && !(near[i] && shut(i, offs[i]))) continue;
      if (i - start > long) {
        long = i - start;
        from = start;
        to = i - 1;
      }
      start = i + 1;
    }
  }
  const pts = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const [rx, rz] = across(i);
    pts[i * 2] = mid[i * 2] + rx * offs[i];
    pts[i * 2 + 1] = mid[i * 2 + 1] + rz * offs[i];
  }
  return { pts, from: from * NODE_M, to: to * NODE_M };
}
