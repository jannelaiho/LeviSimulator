import { SQUARE_STREET } from "../place/venues";
import type { Pt, WorldFeatures } from "../types";
import type { RoadDeck } from "./roadDeck";
import { pointInPolygon } from "./util";

/** How far the paving of the square is drawn above the ground under it. */
export const PAVING_UP_M = 0.09;
export const PAVING_CELL_M = 1.5;

/** The corner with the least x and z of every square metre-and-a-half that is paved, row by row. */
export function pavingCells(poly: readonly Pt[]): Pt[] {
  const xs = poly.map((p) => p[0]),
    zs = poly.map((p) => p[1]);
  const x1 = Math.max(...xs),
    z1 = Math.max(...zs);
  const out: Pt[] = [];
  for (let z = Math.min(...zs); z < z1; z += PAVING_CELL_M)
    for (let x = Math.min(...xs); x < x1; x += PAVING_CELL_M) if (pointInPolygon(x + PAVING_CELL_M / 2, z + PAVING_CELL_M / 2, poly as Pt[])) out.push([x, z]);
  return out;
}

export function squareOutline(roads: WorldFeatures["roads"]): Pt[] | null {
  return (roads.find((r) => r.name === SQUARE_STREET)?.points.slice(0, -1) as Pt[] | undefined) ?? null;
}

/** Whether a slab of the square lies here. */
export function pavedAt(roads: WorldFeatures["roads"]): (x: number, z: number) => boolean {
  const poly = squareOutline(roads);
  if (!poly) return () => false;
  const xs = poly.map((p) => p[0]),
    zs = poly.map((p) => p[1]);
  const x0 = Math.min(...xs),
    z0 = Math.min(...zs),
    x1 = Math.max(...xs) + PAVING_CELL_M,
    z1 = Math.max(...zs) + PAVING_CELL_M;
  const middle = (v: number, from: number): number => from + (Math.floor((v - from) / PAVING_CELL_M) + 0.5) * PAVING_CELL_M;
  return (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1 && pointInPolygon(middle(x, x0), middle(z, z0), poly);
}

/** People and things stand on the paving as they do on a road. */
export function pavingDeck(deck: RoadDeck, roads: WorldFeatures["roads"]): void {
  const cells = pavingCells(squareOutline(roads) ?? []);
  const half = PAVING_CELL_M / 2;
  for (let i = 0; i < cells.length; ) {
    const [x, z] = cells[i];
    let n = 1;
    while (i + n < cells.length && cells[i + n][1] === z && cells[i + n][0] - cells[i + n - 1][0] < PAVING_CELL_M * 1.5) n++;
    deck.rect(x + n * half, z + half, 1, 0, n * half, half, PAVING_UP_M);
    i += n;
  }
}
