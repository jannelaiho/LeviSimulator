import type * as THREE from "three";
import { canvas, tex } from "./geo";

type Pen = CanvasRenderingContext2D;

const SKIN = ["#e6c2a0", "#d8ab86", "#eccfb4", "#c99772"];
const HAIR = ["#5a4634", "#a9a59c", "#8a5a33", "#e2ddd2", "#2f2a27"];
const BACKS = ["#66735f", "#6f6552", "#56666f", "#7a5a4c"];
const COATS = ["#2f4a5f", "#7a2f2c", "#4c5a3c", "#3a3633", "#8a6a3a"];
const FRAMES = ["#c9a24a", "#3b2a1e", "#8d6a3a", "#d8d2c4"];

function regular(g: Pen, who: number, x: number, y: number, w: number, h: number): void {
  const at = (list: string[], k: number) => list[(who * k + (who >> 1)) % list.length];
  const cx = x + w / 2,
    cy = y + h * 0.44,
    r = w * 0.21;
  g.fillStyle = at(BACKS, 3);
  g.fillRect(x, y, w, h);
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = at(COATS, 2);
  g.beginPath();
  g.ellipse(cx, y + h * 1.02, w * 0.4, h * 0.34, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = at(HAIR, 3);
  const cap = who % 4 === 1;
  g.beginPath();
  g.ellipse(cx, cy - r * 0.25, r * 1.14, r * 1.2, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = at(SKIN, 5);
  g.beginPath();
  g.ellipse(cx, cy + r * 0.12, r * 0.96, r * 1.18, 0, 0, Math.PI * 2);
  g.fill();
  if (cap) {
    g.fillStyle = at(COATS, 7);
    g.fillRect(cx - r * 1.15, cy - r * 1.25, r * 2.3, r * 0.75);
    g.fillRect(cx - r * 1.35, cy - r * 0.6, r * 2.7, r * 0.2);
  }
  g.fillStyle = "#2a2320";
  for (const s of [-1, 1]) g.fillRect(cx + s * r * 0.4 - r * 0.13, cy, r * 0.26, r * 0.14);
  g.fillRect(cx - r * 0.35, cy + r * 0.72, r * 0.7, r * 0.1);
  g.fillStyle = "rgba(90,50,30,0.35)";
  g.fillRect(cx - r * 0.1, cy + r * 0.12, r * 0.2, r * 0.36);
  if (who % 3 === 2) {
    g.strokeStyle = "#2a2320";
    g.lineWidth = Math.max(2, r * 0.1);
    for (const s of [-1, 1]) g.strokeRect(cx + s * r * 0.42 - r * 0.3, cy - r * 0.16, r * 0.6, r * 0.48);
  }
  if (who % 5 === 3) {
    g.fillStyle = at(HAIR, 3);
    g.fillRect(cx - r * 0.75, cy + r * 0.85, r * 1.5, r * 0.6);
  }
  g.restore();
}

/** `n` framed portraits side by side; with `away` the last frame is empty and carries that name. */
export function portraitRow(n: number, first: number, away?: string): THREE.CanvasTexture {
  const cell = 96,
    H = 112;
  const [c, g] = canvas(cell * n, H);
  for (let i = 0; i < n; i++) {
    const who = first + i;
    const small = who % 3 === 1 ? 7 : 0;
    const x = i * cell + 5 + small,
      y = 3 + small,
      w = cell - 10 - small * 2,
      h = H - 6 - small * 2;
    g.fillStyle = FRAMES[(who * 3) % FRAMES.length];
    g.fillRect(x, y, w, h);
    g.fillStyle = "#efe7d6";
    g.fillRect(x + 7, y + 7, w - 14, h - 14);
    if (away && i === n - 1) {
      g.fillStyle = "#2a2320";
      g.textAlign = "center";
      g.font = "bold 13px Georgia, serif";
      away.split("|").forEach((line, k) => {
        g.fillText(line, x + w / 2, y + h * 0.42 + k * 17, w - 18);
      });
      continue;
    }
    regular(g, who, x + 11, y + 11, w - 22, h - 28);
    g.fillStyle = "#b8963f";
    g.fillRect(x + w * 0.3, y + h - 13, w * 0.4, 5);
  }
  return tex(c);
}

export function noticeTexture(lines: string[], fg: string, bg: string, aspect: number): THREE.CanvasTexture {
  const H = 192,
    W = Math.min(768, Math.round(H * aspect));
  const [c, g] = canvas(W, H);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = fg;
  g.lineWidth = 5;
  g.strokeRect(8, 8, W - 16, H - 16);
  g.fillStyle = fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const step = (H - 36) / lines.length;
  let size = step * 0.86;
  const fit = () => {
    g.font = `bold ${size}px "Trebuchet MS", Arial, sans-serif`;
    return Math.max(...lines.map((line) => g.measureText(line).width));
  };
  const widest = fit();
  if (widest > W - 44) {
    size *= (W - 44) / widest;
    fit();
  }
  lines.forEach((line, i) => {
    g.fillText(line, W / 2, 18 + step * (i + 0.5));
  });
  return tex(c);
}
