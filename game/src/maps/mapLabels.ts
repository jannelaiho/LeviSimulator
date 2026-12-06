/**
 * Names on the maps, placed per view in priority order so they never overlap: area names when zoomed out, then
 * lifts, piste numbers, lakes and street names as you zoom in. Shared by the minimap (a few labels, ten times a
 * second, so nothing here allocates once the widths are measured) and the big map.
 */
import { type LabelBoxes, type MapView, screenX, screenY } from "./mapMath";
import type { LabelCand, LabelKind, MapData } from "./mapData";
import { FONT, PAL, haloText, pisteBadge } from "./mapPaint";

/** CSS px font size per label kind */
const SIZE: Record<LabelKind, number> = { street: 12, piste: 11, lift: 12, lake: 12, area: 20 };
const WEIGHT: Record<LabelKind, string> = { street: "600", piste: "700", lift: "700", lake: "italic 600", area: "700" };
/** read at draw time: the palette changes at dusk and dawn */
const colorOf = (k: LabelKind): string =>
  k === "street" ? PAL.street : k === "piste" ? "#fff" : k === "lift" ? PAL.liftText : k === "lake" ? PAL.lakeText : PAL.area;

/** font strings by kind for one pixel ratio, built once */
export class LabelFonts {
  readonly font: Record<LabelKind, string>;
  constructor(readonly pr: number) {
    const f = (k: LabelKind) => `${WEIGHT[k]} ${Math.round(SIZE[k] * pr)}px ${FONT}`;
    this.font = { street: f("street"), piste: f("piste"), lift: f("lift"), lake: f("lake"), area: f("area") };
  }
}

function measure(c: CanvasRenderingContext2D, l: LabelCand, fonts: LabelFonts): number {
  if (!l.w) {
    c.font = fonts.font[l.kind];
    l.w = c.measureText(l.text).width / fonts.pr;
  }
  return l.w;
}

/**
 * Draw up to `max` labels of the view into c (canvas px = CSS px × fonts.pr), keeping clear of what `boxes`
 * already holds. Returns how many were drawn.
 */
export function drawLabels(c: CanvasRenderingContext2D, data: MapData, v: MapView, fonts: LabelFonts, boxes: LabelBoxes, max: number): number {
  const pr = fonts.pr;
  let n = 0;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  for (const l of data.labels) {
    if (n >= max) break;
    if (v.mpp > l.maxMpp || v.mpp < l.minMpp) continue;
    const sx = screenX(v, l.x),
      sy = screenY(v, l.z);
    if (sx < -60 || sy < -20 || sx > v.w + 60 || sy > v.h + 20) continue;
    const w = measure(c, l, fonts);
    const h = SIZE[l.kind];
    // a rotated label's box: the bounding box of the turned text
    const cos = Math.abs(Math.cos(l.angle)),
      sin = Math.abs(Math.sin(l.angle));
    const pw = l.kind === "piste" ? w + h * 0.9 : w;
    const bw = (pw * cos + h * sin) / 2 + 2,
      bh = (pw * sin + h * cos) / 2 + 1;
    if (sx - bw < 0 || sy - bh < 0 || sx + bw > v.w || sy + bh > v.h) continue;
    if (!boxes.place(sx - bw, sy - bh, sx + bw, sy + bh)) continue;
    n++;
    c.font = fonts.font[l.kind];
    if (l.kind === "piste") {
      pisteBadge(c, l.text, w * pr, sx * pr, sy * pr, l.diff ?? "unknown", h * 1.25 * pr);
      continue;
    }
    if (l.angle) {
      c.save();
      c.translate(sx * pr, sy * pr);
      c.rotate(l.angle);
      haloText(c, l.text, 0, 0, colorOf(l.kind), 3 * pr);
      c.restore();
    } else haloText(c, l.text, sx * pr, sy * pr, colorOf(l.kind), (l.kind === "area" ? 4 : 3) * pr);
  }
  return n;
}
