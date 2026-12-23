import type { Difficulty } from "../types";

export type Shape = "circle" | "square" | "triangle" | "diamond" | "drop";

/** Line of a run on the map: width and dashes are in widths of the normal run line. */
interface RunShape {
  shape: Shape;
  width: number;
  dash: readonly number[];
}

export const RUN_SHAPE: Record<Difficulty, RunShape> = {
  novice: { shape: "circle", width: 0.55, dash: [0, 1.3] },
  easy: { shape: "square", width: 1, dash: [] },
  intermediate: { shape: "triangle", width: 0.9, dash: [1.6, 1.8] },
  advanced: { shape: "diamond", width: 0.45, dash: [] },
  expert: { shape: "diamond", width: 0.45, dash: [] },
  freeride: { shape: "drop", width: 0.45, dash: [2.6, 1.2, 0, 1.2] },
  unknown: { shape: "circle", width: 0.55, dash: [] },
};

export const TARGET_SHAPE: Record<string, Shape> = { quest: "circle", event: "triangle", ping: "square", hotspot: "diamond" };

type Pen = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "arc" | "closePath" | "rect">;

/** Adds a shape of radius `r` round a point to the open path. */
export function traceShape(c: Pen, shape: Shape, x: number, y: number, r: number): void {
  if (shape === "circle") {
    c.moveTo(x + r, y);
    c.arc(x, y, r, 0, Math.PI * 2);
    return;
  }
  if (shape === "square") {
    c.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
    return;
  }
  if (shape === "diamond") {
    c.moveTo(x, y - r * 1.2);
    c.lineTo(x + r * 1.2, y);
    c.lineTo(x, y + r * 1.2);
    c.lineTo(x - r * 1.2, y);
  } else {
    const up = shape === "triangle" ? 1 : -1;
    c.moveTo(x, y - up * r * 1.15);
    c.lineTo(x + r * 1.15, y + up * r * 0.85);
    c.lineTo(x - r * 1.15, y + up * r * 0.85);
  }
  c.closePath();
}
