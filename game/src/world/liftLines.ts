/** A lift's ropes with what hangs on them, as one wall: carriers come by too often for a gap between them to be a way through. */
interface LiftLine {
  /** x, y, z of the line midway between the two ropes */
  pts: readonly number[];
  half: number;
  over: number;
  under: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export type Push = (dx: number, dz: number) => void;

export const liftLines: LiftLine[] = [];

export function addLiftLine(pts: readonly number[], half: number, over: number, under: number): void {
  const line: LiftLine = { pts, half, over, under, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < pts.length; i += 3) {
    line.x0 = Math.min(line.x0, pts[i] - half);
    line.x1 = Math.max(line.x1, pts[i] + half);
    line.z0 = Math.min(line.z0, pts[i + 2] - half);
    line.z1 = Math.max(line.z1, pts[i + 2] + half);
  }
  liftLines.push(line);
}

/** Tells `push` how far each lift line moves an upright cylinder, standing at height y, to its nearer side. */
export function offLiftLines(x: number, y: number, z: number, radius: number, height: number, push: Push): void {
  for (const l of liftLines) {
    if (x < l.x0 - radius || x > l.x1 + radius || z < l.z0 - radius || z > l.z1 + radius) continue;
    const { pts } = l;
    let best = Infinity,
      at = 0,
      along = 0;
    for (let i = 0; i + 5 < pts.length; i += 3) {
      const ex = pts[i + 3] - pts[i],
        ez = pts[i + 5] - pts[i + 2];
      const t = Math.max(0, Math.min(1, ((x - pts[i]) * ex + (z - pts[i + 2]) * ez) / (ex * ex + ez * ez || 1)));
      const dx = x - pts[i] - ex * t,
        dz = z - pts[i + 2] - ez * t;
      const d2 = dx * dx + dz * dz;
      if (d2 >= best) continue;
      best = d2;
      at = i;
      along = t;
    }
    const reach = l.half + radius;
    if (best >= reach * reach) continue;
    const ex = pts[at + 3] - pts[at],
      ey = pts[at + 4] - pts[at + 1],
      ez = pts[at + 5] - pts[at + 2];
    const run = Math.hypot(ex, ez) || 1;
    const rope = pts[at + 1] + ey * along;
    const rise = (Math.abs(ey) / run) * radius;
    if (y >= rope + l.over + rise || y + height <= rope - l.under - rise) continue;
    const d = Math.sqrt(best);
    if (d > 0.01) push(((x - pts[at] - ex * along) / d) * (reach - d), ((z - pts[at + 2] - ez * along) / d) * (reach - d));
    else push((-ez / run) * reach, (ex / run) * reach);
  }
}
