export const GAP = 6;
const STICKINESS = 0.5;

export interface Spot {
  x: number;
  y: number;
}

export class Boxes {
  readonly at = new Float32Array(4 * 48);
  n = 0;

  clear(): void {
    this.n = 0;
  }

  add(left: number, top: number, right: number, bottom: number): void {
    const i = this.n * 4;
    if (i >= this.at.length) return;
    this.at[i] = left;
    this.at[i + 1] = top;
    this.at[i + 2] = right;
    this.at[i + 3] = bottom;
    this.n++;
  }

  hits(x: number, y: number, w: number, h: number): boolean {
    const a = this.at;
    for (let i = 0; i < this.n * 4; i += 4) if (x < a[i + 2] && x + w > a[i] && y < a[i + 3] && y + h > a[i + 1]) return true;
    return false;
  }
}

/** Moves a w by h label the shortest way out of the boxes. `last` is where it was, so near ties do not flicker. */
export function clearSpot(spot: Spot, w: number, h: number, boxes: Boxes, maxX: number, maxY: number, last: Spot | null, minX = 0): void {
  if (!boxes.hits(spot.x, spot.y, w, h)) return;
  const { x: x0, y: y0 } = spot;
  const a = boxes.at;
  const sides = boxes.n * 2 + 1;
  let best = Infinity;
  for (let i = 0; i < sides; i++) {
    const bx = (i >> 1) * 4;
    const x = i === sides - 1 ? x0 : i & 1 ? a[bx + 2] + GAP : a[bx] - w - GAP;
    if (x < minX || x > maxX) continue;
    for (let j = 0; j < sides; j++) {
      const by = (j >> 1) * 4;
      const y = j === sides - 1 ? y0 : j & 1 ? a[by + 3] + GAP : a[by + 1] - h - GAP;
      if (y < 0 || y > maxY) continue;
      let cost = Math.hypot(x - x0, y - y0);
      if (last) cost += STICKINESS * Math.hypot(x - last.x, y - last.y);
      if (cost >= best || boxes.hits(x, y, w, h)) continue;
      best = cost;
      spot.x = x;
      spot.y = y;
    }
  }
}
