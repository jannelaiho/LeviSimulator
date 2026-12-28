import { hashStr, rng } from "../seeded";
import { FIRST_YEAR, type Year } from "./book";
import { BOXES, boxesOf, kmText, linesOf, remarkOf, totalKm } from "./lines";

/** The paper is a skier's kilometre card of the 1970s: a folded card in one printing ink, a box crossed off in pencil for each kilometre, typed remarks, a club's date stamp. */
export const HALF_W = 270;
export const HALF_H = 250;
export const sizeOf = (upright: boolean): { w: number; h: number } => (upright ? { w: HALF_W, h: HALF_H * 2 } : { w: HALF_W * 2, h: HALF_H });

export interface Sheet {
  y: Year;
  name: string;
  stamped: string;
  upright: boolean;
}

type Pen = CanvasRenderingContext2D;

const CARD = "#ccd6c3";
const PRINT = "#23483a";
const PENCIL = "#34363c";
const TYPED = "#22242a";
const PAD = "#5a2f63";
const FACE = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const TYPE_FACE = '"Courier New", Courier, monospace';
const TAU = Math.PI * 2;

const EDGE = 13;
const COLS = 10;
const GRID_Y = 45;
const BOX = 17.6;
const LINES_Y = 37;
const LINE_H = 17.4;

/** A pencil's way through each figure, in a field 10 wide and 14 high. */
const FIGURES: Record<string, string> = {
  "0": "M6 .8C2 .6 .8 5 1 8.5C1.3 12.5 3 13.7 5 13.5C8.2 13 9.2 9 8.9 5.5C8.6 2.5 7.4 .9 5.4 1",
  "1": "M2.6 4.2L6 .8L5.2 13.6",
  "2": "M1.4 3.6C2 .4 8 -.2 8.2 3.6C8.3 7 3.2 10 1 13.2C3.5 12.5 6.5 13.3 9 12.7",
  "3": "M1.6 1.8C4 .2 8 .6 7.8 3.5C7.6 6 5 6.5 3.8 6.6C7 6.4 9.2 8 8.6 10.6C8 13.8 3 14.2 1 12",
  "4": "M4.6 .8C3.8 4 2.6 6.5 1 9.3C4 8.9 7 9 9.2 8.8M7 5.6L6.2 13.7",
  "5": "M2.6 1.2L1.9 6.2C5 4.9 8.9 6 8.6 9.5C8.2 13.5 3.5 14.3 1.2 12.3M2.6 1.2C4.5 1.5 6.5 1.3 8.6 .9",
  "6": "M7.4 .8C3.5 2.5 1 6.5 1.2 10C1.4 13.5 5 14.3 7.3 12.3C9.4 10.2 8 7 5.4 7.1C3.4 7.2 2 8.7 1.5 10.3",
  "7": "M1 1.5C4 1.9 6.5 1.5 9 1C7 5 5 9 3.9 13.7M3 7.4L7.9 6.9",
  "8": "M7.6 2.4C5.5 -.4 1.7 1 2.3 3.8C3 6.5 8.5 7.3 8.5 10.5C8.3 14 2 14.5 1.4 11C1 8 6.5 6.5 7.8 3.8C8 3.2 7.9 2.7 7.6 2.4",
  "9": "M8.2 3.8C7.5 .4 2.3 .4 1.7 4C1.3 7.5 6.5 8 8.2 4.2C8.3 7.5 7.7 10.5 6.5 13.6",
  ".": "M2 13L2.7 13.5",
  "–": "M1.5 7.6C4 6.9 6 7.6 9 7",
};
const FIGURE_H = 14;
const widthOf = (c: string): number => (c === "." ? 5 : 11);

const SIGNATURE =
  "M4 25C9 17 12 9 14 3M6 6C14 -1 24 2 20 9C17 14 11 14 10 13M22 17C27 16 28 11 25 12C21 13 21 20 26 20C29 20 31 16 32 13C32 16 31 18 31 20C33 15 35 12 38 13M45 5C43 11 41 17 42 20C44 21 46 18 47 16M53 4C51 10 49 17 50 20C52 21 54 18 55 15C55 18 55 21 58 19C62 16 66 18 74 14M40 10C47 8 53 9 60 7M57 9L57.6 9.4M12 27C30 23 50 25 71 21";

function pencil(g: Pen, width: number): void {
  g.strokeStyle = PENCIL;
  g.lineWidth = width;
  g.lineCap = g.lineJoin = "round";
  g.setLineDash([]);
}

/** Writes from `x` on, or up to it, and gives the width it took. */
function byHand(g: Pen, text: string, x: number, base: number, h: number, seed: string, toLeft = false): number {
  const rnd = rng(hashStr(seed + text));
  const k = h / FIGURE_H;
  let w = 0;
  for (const c of text) w += widthOf(c) * k;
  let at = toLeft ? x - w : x;
  pencil(g, 1.35 / k);
  for (const c of text) {
    const way = FIGURES[c];
    if (way) {
      g.save();
      g.translate(at + rnd() * 0.5, base - h + (rnd() - 0.5) * 1.1);
      g.scale(k, k);
      g.transform(1, 0, -0.1 + (rnd() - 0.5) * 0.09, 1, 1, 0);
      g.globalAlpha = 0.82 + rnd() * 0.14;
      g.stroke(new Path2D(way));
      g.restore();
    }
    at += widthOf(c) * k;
  }
  return w;
}

function stock(g: Pen, w: number, h: number, upright: boolean): void {
  g.fillStyle = CARD;
  g.fillRect(0, 0, w, h);
  const rnd = rng(1974);
  for (let i = 0; i < 620; i++) {
    g.fillStyle = i % 3 ? "rgba(50,70,48,.09)" : "rgba(255,255,244,.2)";
    g.fillRect(rnd() * w, rnd() * h, 0.6 + rnd() * 3.5, 0.6);
  }
  const [x1, y1] = upright ? [0, 7] : [7, 0];
  const cx = upright ? 0 : HALF_W;
  const cy = upright ? HALF_H : 0;
  const fold = g.createLinearGradient(cx - x1, cy - y1, cx + x1, cy + y1);
  fold.addColorStop(0, "rgba(30,45,30,0)");
  fold.addColorStop(0.48, "rgba(30,45,30,.2)");
  fold.addColorStop(0.52, "rgba(255,255,245,.45)");
  fold.addColorStop(1, "rgba(255,255,245,0)");
  g.fillStyle = fold;
  g.fillRect(cx - x1, cy - y1, upright ? w : 14, upright ? 14 : h);
}

function boxesHalf(g: Pen, y: Year): void {
  const km = totalKm(y);
  const { step } = boxesOf(km);
  g.fillStyle = g.strokeStyle = PRINT;
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.font = `bold 25px ${FACE}`;
  g.fillText("HIIHTOKORTTI", EDGE, 31, HALF_W - EDGE * 2);
  g.fillRect(EDGE, 36, HALF_W - EDGE * 2, 1.4);

  g.lineWidth = 0.8;
  g.beginPath();
  for (let i = 0; i <= COLS; i++) {
    g.moveTo(EDGE + i * BOX, GRID_Y);
    g.lineTo(EDGE + i * BOX, GRID_Y + COLS * BOX);
    g.moveTo(EDGE, GRID_Y + i * BOX);
    g.lineTo(EDGE + COLS * BOX, GRID_Y + i * BOX);
  }
  g.stroke();
  g.font = `7px ${FACE}`;
  g.textAlign = "center";
  g.globalAlpha = 0.75;
  for (let i = 0; i < BOXES; i++) {
    const at = boxAt(i);
    g.fillText(String((i + 1) * step), at.x, at.y + 2.5, BOX - 2);
  }
  g.globalAlpha = 1;

  const x = EDGE + COLS * BOX + 9;
  g.textAlign = "left";
  g.font = `11px ${FACE}`;
  g.fillText("One box is", x, GRID_Y + 9);
  g.font = `bold 15px ${FACE}`;
  g.fillText(`${step} km`, x, GRID_Y + 26);
  g.font = `11px ${FACE}`;
  g.fillText("On skis", x, GRID_Y + 122);
  g.fillText("in all, km", x, GRID_Y + 134);
  g.fillRect(x, GRID_Y + 164, HALF_W - EDGE - x, 0.8);
  const text = kmText(km);
  byHand(g, text, x + 1, GRID_Y + 161, text.length > 4 ? 16 : 20, "all");

  g.fillStyle = PRINT;
  g.font = `10.5px ${FACE}`;
  g.fillText(y.y === FIRST_YEAR ? "Counted since 5 December. A short year." : "A box is crossed when it is full.", EDGE, HALF_H - 13);
}

function linesHalf(g: Pen, o: Sheet): void {
  const right = HALF_W - EDGE;
  g.fillStyle = PRINT;
  g.textAlign = "left";
  g.font = `11px ${FACE}`;
  g.fillText("Skier", EDGE, 24);
  g.fillText("Year", right - 57, 24);
  g.fillRect(EDGE + 30, 27, right - 64 - EDGE - 30, 0.8);
  g.fillRect(right - 31, 27, 31, 0.8);
  g.fillStyle = TYPED;
  g.font = `bold 13px ${TYPE_FACE}`;
  g.fillText(o.name, EDGE + 32, 24, right - 68 - EDGE - 32);
  g.fillText(String(o.y.y), right - 31, 24, 31);

  linesOf(o.y).forEach((l, i) => {
    const base = LINES_Y + (i + 1) * LINE_H;
    g.fillStyle = g.strokeStyle = PRINT;
    g.font = `12.5px ${FACE}`;
    g.textAlign = "left";
    g.fillText(l.label, EDGE, base - 3.5);
    const from = EDGE + g.measureText(l.label).width + 5;
    g.lineWidth = 1;
    g.lineCap = "butt";
    g.setLineDash([1, 2.4]);
    g.beginPath();
    g.moveTo(from, base - 2.5);
    g.lineTo(right - 32, base - 2.5);
    g.stroke();
    g.fillText(l.unit, right - 29, base - 3.5, 29);
    byHand(g, l.value, right - 35, base - 3, 12.5, l.label, true);
  });

  const foot = LINES_Y + 8 * LINE_H;
  g.fillStyle = PRINT;
  g.fillRect(EDGE, foot + 5, right - EDGE, 1.4);
  g.textAlign = "left";
  g.font = `11px ${FACE}`;
  g.fillText("Remarks", EDGE, foot + 18);
  g.fillStyle = TYPED;
  g.font = `bold 11px ${TYPE_FACE}`;
  g.fillText(remarkOf(o.y), EDGE + 50, foot + 18, right - EDGE - 50);

  g.fillStyle = PRINT;
  g.fillRect(EDGE, HALF_H - 22, 118, 0.8);
  g.font = `10.5px ${FACE}`;
  g.fillText("Pappa Pertti, keeper of the tracks", EDGE, HALF_H - 11);
  g.save();
  g.translate(EDGE + 10, HALF_H - 47);
  g.transform(1.08, 0, 0, 0.86, 0, 0);
  pencil(g, 1.3);
  g.globalAlpha = 0.9;
  g.stroke(new Path2D(SIGNATURE));
  g.restore();
  stamp(g, right - 36, HALF_H - 33, o.stamped);
}

function stamp(g: Pen, x: number, y: number, date: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(-0.13);
  g.globalCompositeOperation = "multiply";
  g.globalAlpha = 0.82;
  g.fillStyle = g.strokeStyle = PAD;
  g.lineWidth = 1.5;
  g.beginPath();
  g.ellipse(0, 0, 36, 22, 0, 0, TAU);
  g.stroke();
  g.lineWidth = 0.7;
  g.beginPath();
  g.ellipse(0, 0, 33, 19, 0, 0, TAU);
  g.moveTo(-32, -5.5);
  g.lineTo(32, -5.5);
  g.moveTo(-32, 6.5);
  g.lineTo(32, 6.5);
  g.stroke();
  g.textAlign = "center";
  g.font = `bold 8.5px ${FACE}`;
  g.fillText("SIRKKA", 0, -8.5);
  g.fillText("LEVI", 0, 15);
  g.font = `bold 11px ${FACE}`;
  g.fillText(date, 0, 4.5);
  g.restore();
}

const boxAt = (i: number): { x: number; y: number } => ({
  x: EDGE + ((i % COLS) + 0.5) * BOX,
  y: GRID_Y + (Math.floor(i / COLS) + 0.5) * BOX,
});

/** Crosses the boxes from number `from` up to, not including, number `to`, on a card already drawn. */
export function crossBoxes(c: HTMLCanvasElement, upright: boolean, from: number, to: number): void {
  const g = c.getContext("2d")!;
  const px = c.width / sizeOf(upright).w;
  g.save();
  g.setTransform(px, 0, 0, px, 0, 0);
  for (let i = from; i < to; i++) {
    const rnd = rng(i * 7919 + 11);
    const { x, y } = boxAt(i);
    const r = BOX * 0.4;
    const off = (): number => (rnd() - 0.5) * 3.4;
    pencil(g, 1.2 + rnd() * 0.5);
    g.globalAlpha = 0.72 + rnd() * 0.22;
    g.beginPath();
    g.moveTo(x - r + off(), y - r + off());
    g.quadraticCurveTo(x + off(), y + off(), x + r + off(), y + r + off());
    g.moveTo(x + r + off(), y - r + off());
    g.quadraticCurveTo(x + off(), y + off(), x - r + off(), y + r + off());
    g.stroke();
  }
  g.restore();
}

/** The card with everything on it but the crosses. */
export function drawCard(o: Sheet, px: number): HTMLCanvasElement {
  const { w, h } = sizeOf(o.upright);
  const c = document.createElement("canvas");
  c.width = Math.round(w * px);
  c.height = Math.round(h * px);
  const g = c.getContext("2d")!;
  g.scale(px, px);
  stock(g, w, h, o.upright);
  boxesHalf(g, o.y);
  g.translate(o.upright ? 0 : HALF_W, o.upright ? HALF_H : 0);
  linesHalf(g, o);
  return c;
}
