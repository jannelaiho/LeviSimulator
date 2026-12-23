const ROWS = 256;
/** Rows painted beyond each strip and thrown away: a browser rounds an edge a little differently where the canvas ends. */
const SPARE = 8;

/** Paints a square of `res` pixels strip by strip, so that a phone never holds a canvas of the whole. `take` gets each pixel as one number, red in its lowest byte. `paint` draws all of it each time; it may skip what lies outside rows `top` to `bottom`. */
export function paintBands(
  res: number,
  paint: (g: CanvasRenderingContext2D, top: number, bottom: number) => void,
  take: (pixels: Uint32Array, firstPixel: number) => void,
): void {
  const c = document.createElement("canvas");
  c.width = res;
  c.height = ROWS + 2 * SPARE;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  for (let top = 0; top < res; top += ROWS) {
    g.setTransform(1, 0, 0, 1, 0, SPARE - top);
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#000";
    g.fillRect(0, top - SPARE, res, c.height);
    paint(g, top - SPARE, top + ROWS + SPARE);
    const d = g.getImageData(0, SPARE, res, ROWS).data;
    take(new Uint32Array(d.buffer, d.byteOffset, d.length / 4), top * res);
  }
  c.width = c.height = 1;
}
