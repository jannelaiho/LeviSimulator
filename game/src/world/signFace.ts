import * as THREE from "three";

/** A board with the picture on both faces, thick enough to hide a post inside it. The thin edges take the colour of the picture's corner. */
export function boardGeometry(w: number, h: number, d: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < 16; i++) uv.setXY(i, 0.004, 0.004);
  return geo;
}

export interface SignLine {
  text: string;
  px: number;
  color: string;
  bold?: boolean;
}
interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}
const LINE = 1.22;
/** A line that has to shrink more than this goes on two lines instead. */
const SHRINK = 0.85;

function halves(text: string, width: (t: string) => number): string[] {
  const dot = text.indexOf(" · ");
  if (dot > 0) return [text.slice(0, dot), text.slice(dot + 3)];
  const words = text.split(" ");
  if (words.length < 2) return [text];
  let best = [text],
    widest = Infinity;
  for (let k = 1; k < words.length; k++) {
    const parts = [words.slice(0, k).join(" "), words.slice(k).join(" ")];
    const w = Math.max(...parts.map(width));
    if (w < widest) {
      widest = w;
      best = parts;
    }
  }
  return best;
}

/** Writes the lines one under another in the middle of the area, each as large as asked or as large as fits. */
export function paintLines(g: CanvasRenderingContext2D, area: Area, lines: SignLine[], family = "sans-serif"): void {
  const font = (l: SignLine, px: number) => `${l.bold ? "bold " : ""}${px}px ${family}`;
  const rows = lines.flatMap((l) => {
    g.font = font(l, l.px);
    const width = (t: string) => g.measureText(t).width;
    const parts = width(l.text) * SHRINK > area.w ? halves(l.text, width) : [l.text];
    const px = l.px * Math.min(1, area.w / Math.max(...parts.map(width)));
    return parts.map((text) => ({ l, text, px }));
  });
  g.save();
  const fit = Math.min(1, area.h / rows.reduce((sum, r) => sum + r.px * LINE, 0));
  g.textAlign = "center";
  g.textBaseline = "middle";
  let y = area.y + (area.h - rows.reduce((sum, r) => sum + r.px * LINE * fit, 0)) / 2;
  for (const { l, text, px } of rows) {
    const size = Math.floor(px * fit);
    g.font = font(l, size);
    g.fillStyle = l.color;
    g.fillText(text, area.x + area.w / 2, y + (px * fit * LINE) / 2, area.w);
    y += px * fit * LINE;
  }
  g.restore();
}
