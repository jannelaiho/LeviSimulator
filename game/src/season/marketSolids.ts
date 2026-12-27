export type Placed = readonly [number, number, number];

export const MARKET_SOLIDS = "season-market";

const STALL = { halfW: 1.35, halfD: 1.05, back: 0.2, high: 3 };
const HUT = { halfW: 1.1, halfD: 0.9, back: 0, high: 2.85 };
const TREE = { r: 0.8, high: 4.7 };

export interface MarketSolids {
  list: number[];
  /** Ground and height of each, so that what flies over it is not stopped. */
  heights: number[];
}

export function marketSolids(hut: Placed, stalls: readonly Placed[], trees: readonly Placed[], groundAt: (x: number, z: number) => number): MarketSolids {
  const list: number[] = [];
  const heights: number[] = [];
  const box = ([x, z, yaw]: Placed, b: typeof STALL) => {
    list.push(x - Math.sin(yaw) * b.back, z - Math.cos(yaw) * b.back, b.halfW, b.halfD, yaw);
    heights.push(groundAt(x, z), b.high);
  };
  box(hut, HUT);
  for (const s of stalls) box(s, STALL);
  for (const [x, z] of trees) {
    list.push(x, z, TREE.r, 0, 0);
    heights.push(groundAt(x, z), TREE.high);
  }
  return { list, heights };
}
