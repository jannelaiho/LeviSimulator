/**
 * (skis) Rental points + the SkiBuddy courier on the minimap and the trail map (M). Filled by src/player/skiHire.ts,
 * drawn by src/ui/minimap.ts and src/ui/map.ts. No three.js here.
 */
export interface SkiPoi {
  x: number;
  z: number;
  name: string;
}

/** every rental point outdoors (huts + the Ski Rental shop door) */
export const SKI_POIS: SkiPoi[] = [];
/** the local courier while it's out */
export const skiCourier = { x: 0, z: 0, on: false };
/** minimap: rental icons only within this many metres of you */
export const SKI_POI_RANGE = 650;

/** A small ski-rental sign: blue square, two crossed white skis. size = half width in canvas px. */
export function drawSkiIcon(c: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const s = size;
  c.save();
  c.fillStyle = "#1268c4";
  c.strokeStyle = "#fff";
  c.lineWidth = Math.max(1, s * 0.22);
  c.beginPath();
  c.rect(x - s, y - s, 2 * s, 2 * s);
  c.fill();
  c.stroke();
  c.strokeStyle = "#fff";
  c.lineWidth = Math.max(1, s * 0.26);
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(x - s * 0.55, y + s * 0.6);
  c.lineTo(x + s * 0.45, y - s * 0.65);
  c.moveTo(x + s * 0.55, y + s * 0.6);
  c.lineTo(x - s * 0.45, y - s * 0.65);
  c.stroke();
  c.restore();
}

/** Draw the rental points (+ the courier). toXY maps world x/z to canvas px; px = dpr; range = only within this of (mx, mz). */
export function drawSkiPois(
  c: CanvasRenderingContext2D,
  toXY: (x: number, z: number) => [number, number],
  px: number,
  w: number,
  h: number,
  o: { labels?: boolean; range?: number; mx?: number; mz?: number; size?: number } = {},
): void {
  const size = (o.size ?? 5) * px;
  for (const p of SKI_POIS) {
    if (o.range !== undefined && Math.hypot(p.x - (o.mx ?? 0), p.z - (o.mz ?? 0)) > o.range) continue;
    const [x, y] = toXY(p.x, p.z);
    if (x < -size || y < -size || x > w + size || y > h + size) continue;
    drawSkiIcon(c, x, y, size);
    if (o.labels) {
      c.save();
      c.font = `700 ${Math.round(12 * px)}px "DIN Condensed", "Bahnschrift", "Arial Narrow", sans-serif`;
      c.textAlign = "start";
      c.lineWidth = 3 * px;
      c.strokeStyle = "rgba(0,0,0,0.8)";
      c.strokeText(p.name, x + size + 3 * px, y + 4 * px);
      c.fillStyle = "#cfe6ff";
      c.fillText(p.name, x + size + 3 * px, y + 4 * px);
      c.restore();
    }
  }
  if (skiCourier.on) {
    const [x, y] = toXY(skiCourier.x, skiCourier.z);
    if (x > -8 && y > -8 && x < w + 8 && y < h + 8) {
      c.save();
      c.fillStyle = "#13c4d9";
      c.strokeStyle = "#fff";
      c.lineWidth = 1.5 * px;
      c.beginPath();
      c.arc(x, y, 4 * px, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.restore();
    }
  }
}
