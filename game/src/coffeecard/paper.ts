import { LEAVES } from "../../../places/levi/content/coffeecard/places";
import type { CardPlace, Mark } from "./types";

/** The paper is a ration card for coffee as people kept in their wallets in the 1940s: thin brown card, one printing ink, numbered coupons. */
export const LEAF_W = 460;
export const LEAF_H = 326;
const EDGE = 12;
const HEAD = 36;
const FOOT = 22;
const COLS = 3;
const COUPON_W = (LEAF_W - EDGE * 2) / COLS;
const COUPON_H = (LEAF_H - HEAD - FOOT) / 3;
const STAMP = 67;

const CARD = "#d8cba9";
const PRINT = "#6d4a36";
const PADS: Record<CardPlace["pad"], string> = { cafe: "#46378c", bar: "#a32b2a", hotel: "#1d4560" };
const FACE = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const STAMP_FACE = "Georgia, serif";

type Pen = CanvasRenderingContext2D;

const seeded = (seed: number): (() => number) => {
  let a = seed * 2654435761;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const couponAt = (i: number): { x: number; y: number } => ({
  x: EDGE + ((i % COLS) + 0.5) * COUPON_W,
  y: HEAD + (Math.floor(i / COLS) + 0.42) * COUPON_H,
});

function carve(g: Pen, marks: readonly Mark[], ink: string): void {
  g.fillStyle = g.strokeStyle = ink;
  g.lineCap = g.lineJoin = "round";
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const m of marks) {
    g.globalCompositeOperation = "cut" in m && m.cut ? "destination-out" : "source-over";
    if ("line" in m) {
      g.lineWidth = m.w;
      g.stroke(new Path2D(m.line));
    } else if ("text" in m) {
      g.font = `bold ${m.px}px ${STAMP_FACE}`;
      g.fillText(m.text, m.x, m.y);
    } else g.fill(new Path2D("ink" in m ? m.ink : m.cut));
  }
}

function wear(g: Pen, rnd: () => number): void {
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 190; i++) {
    g.globalAlpha = 0.35 + rnd() * 0.6;
    g.beginPath();
    g.arc(rnd() * 100, rnd() * 100, 0.25 + rnd() * rnd() * 1.3, 0, 7);
    g.fill();
  }
  g.globalAlpha = 1;
  const a = rnd() * Math.PI * 2;
  const light = g.createLinearGradient(50 + Math.cos(a) * 55, 50 + Math.sin(a) * 55, 50 - Math.cos(a) * 30, 50 - Math.sin(a) * 30);
  light.addColorStop(0, "rgba(0,0,0,.62)");
  light.addColorStop(0.5, "rgba(0,0,0,.12)");
  light.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = light;
  g.fillRect(-10, -10, 120, 120);
}

/** Puts the ink of coupon `i` on a drawn leaf. A place always stamps the same way, so the card looks the same each time it is taken out. */
export function stampCoupon(to: HTMLCanvasElement, leaf: number, i: number): void {
  const place = LEAVES[leaf][i];
  const px = to.width / LEAF_W;
  const rnd = seeded(leaf * 9 + i + 1);
  const rubber = document.createElement("canvas");
  rubber.width = rubber.height = Math.ceil(STAMP * px * 1.1);
  const r = rubber.getContext("2d")!;
  r.scale(rubber.width / 110, rubber.width / 110);
  r.translate(5, 5);
  carve(r, place.stamp, PADS[place.pad]);
  wear(r, rnd);
  const g = to.getContext("2d")!;
  const at = couponAt(i);
  g.save();
  g.setTransform(px, 0, 0, px, 0, 0);
  g.translate(at.x + (rnd() - 0.5) * 22, at.y + (rnd() - 0.5) * 5);
  g.rotate((rnd() - 0.5) * 0.44);
  g.globalCompositeOperation = "multiply";
  g.globalAlpha = 0.93;
  g.drawImage(rubber, -STAMP * 0.55, -STAMP * 0.55, STAMP * 1.1, STAMP * 1.1);
  g.restore();
}

function underprint(g: Pen): void {
  g.lineWidth = 0.6;
  g.globalAlpha = 0.2;
  for (let k = 0; k < 26; k++) {
    g.beginPath();
    for (let x = EDGE; x <= LEAF_W - EDGE; x += 4) {
      const y = HEAD + 5 + k * 10.1 + Math.sin(x / 23 + k * 0.5) * 6 * Math.cos(x / 71);
      if (x === EDGE) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
}

function printed(g: Pen, leaf: number): void {
  g.fillStyle = CARD;
  g.fillRect(0, 0, LEAF_W, LEAF_H);
  const rnd = seeded(71 + leaf);
  for (let i = 0; i < 420; i++) {
    g.fillStyle = i % 3 ? "rgba(92,70,42,.13)" : "rgba(255,250,232,.2)";
    g.fillRect(rnd() * LEAF_W, rnd() * LEAF_H, 1 + rnd() * 5, 0.7);
  }
  g.fillStyle = g.strokeStyle = PRINT;
  underprint(g);
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.font = `bold 23px ${FACE}`;
  g.fillText("KAHVIKORTTI", EDGE, 27);
  g.textAlign = "right";
  g.font = `bold 13px ${FACE}`;
  g.fillText(`SIRKKA · ${leaf + 1} / ${LEAVES.length}`, LEAF_W - EDGE, 26);
  g.lineWidth = 1.6;
  g.strokeRect(EDGE, HEAD, LEAF_W - EDGE * 2, LEAF_H - HEAD - FOOT);
  g.lineWidth = 1;
  g.setLineDash([3, 3]);
  g.beginPath();
  for (let k = 1; k < 3; k++) {
    g.moveTo(EDGE + k * COUPON_W, HEAD);
    g.lineTo(EDGE + k * COUPON_W, LEAF_H - FOOT);
    g.moveTo(EDGE, HEAD + k * COUPON_H);
    g.lineTo(LEAF_W - EDGE, HEAD + k * COUPON_H);
  }
  g.stroke();
  g.setLineDash([]);
  LEAVES[leaf].forEach((p, i) => {
    const x = EDGE + (i % COLS) * COUPON_W,
      y = HEAD + Math.floor(i / COLS) * COUPON_H;
    g.textAlign = "left";
    g.font = `11px ${FACE}`;
    g.fillText(String(leaf * 9 + i + 1), x + 5, y + 13);
    g.textAlign = "center";
    g.font = `bold 15.5px ${FACE}`;
    g.fillText(p.name, x + COUPON_W / 2, y + COUPON_H - 7, COUPON_W - 10);
  });
  g.textAlign = "center";
  g.font = `12px ${FACE}`;
  g.fillText(
    leaf === LEAVES.length - 1 ? "Full card: free coffee at all of these." : "One stamp a place, for anything you eat or drink.",
    LEAF_W / 2,
    LEAF_H - 7,
  );
}

export function drawLeaf(leaf: number, stamped: ReadonlySet<string>, px: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.round(LEAF_W * px);
  c.height = Math.round(LEAF_H * px);
  const g = c.getContext("2d")!;
  g.scale(px, px);
  printed(g, leaf);
  LEAVES[leaf].forEach((p, i) => {
    if (stamped.has(p.venue)) stampCoupon(c, leaf, i);
  });
  return c;
}
