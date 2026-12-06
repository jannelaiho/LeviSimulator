/**
 * (bargames) Standard dartboard geometry + scoring + a canvas texture that matches it exactly.
 * Board-local coordinates in metres: u = right, v = up, origin at the bull (as the thrower sees it).
 */
import * as THREE from "three";

/** clockwise from the top */
export const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** ring radii (m): inner bull, outer bull, treble in/out, double in/out */
export const R = { bull: 0.00635, outer: 0.0159, tIn: 0.099, tOut: 0.107, dIn: 0.162, dOut: 0.17 };
/** radius of the whole board incl. the black number ring */
export const BOARD_R = 0.225;

export interface Hit {
  /** points */
  pts: number;
  /** "T20", "D16", "5", "BULL", "25", "miss" */
  label: string;
  /** 1 single, 2 double, 3 treble (bulls: 25 = 1, 50 = 2); 0 = miss */
  mul: number;
}

export function scoreAt(u: number, v: number): Hit {
  const r = Math.hypot(u, v);
  if (r <= R.bull) return { pts: 50, label: "BULL", mul: 2 };
  if (r <= R.outer) return { pts: 25, label: "25", mul: 1 };
  if (r > R.dOut) return { pts: 0, label: "miss", mul: 0 };
  let a = (Math.atan2(u, v) * 180) / Math.PI; // 0 = up, clockwise
  a = (a + 9 + 360) % 360;
  const n = SECTORS[Math.floor(a / 18) % 20];
  if (r >= R.tIn && r <= R.tOut) return { pts: n * 3, label: `T${n}`, mul: 3 };
  if (r >= R.dIn) return { pts: n * 2, label: `D${n}`, mul: 2 };
  return { pts: n, label: String(n), mul: 1 };
}

/** Centre of a bed: number n (0 = bull), mul 1 (fat single, outer part), 2 double, 3 treble. */
export function aimPoint(n: number, mul: number): { u: number; v: number } {
  if (n === 0 || n === 25) return { u: 0, v: 0 };
  const i = SECTORS.indexOf(n);
  const a = (i * 18 * Math.PI) / 180;
  const r = mul === 3 ? (R.tIn + R.tOut) / 2 : mul === 2 ? (R.dIn + R.dOut) / 2 : (R.tOut + R.dIn) / 2;
  return { u: Math.sin(a) * r, v: Math.cos(a) * r };
}

/** Square texture covering BOARD_R in each direction (a new one per call: the owner disposes it). */
export function dartboardTexture(): THREE.CanvasTexture {
  const S = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d")!;
  const k = S / 2 / BOARD_R;
  const C = S / 2;
  g.fillStyle = "#151515";
  g.beginPath();
  g.arc(C, C, S / 2, 0, Math.PI * 2);
  g.fill();
  const wedge = (r0: number, r1: number, i: number, col: string) => {
    // canvas angle 0 = +x, clockwise (y down); our 0 = up
    const a0 = ((i * 18 - 9 - 90) * Math.PI) / 180,
      a1 = ((i * 18 + 9 - 90) * Math.PI) / 180;
    g.fillStyle = col;
    g.beginPath();
    g.arc(C, C, r1 * k, a0, a1);
    g.arc(C, C, r0 * k, a1, a0, true);
    g.closePath();
    g.fill();
  };
  for (let i = 0; i < 20; i++) {
    const even = i % 2 === 0;
    wedge(R.outer, R.tIn, i, even ? "#151515" : "#efe2c0");
    wedge(R.tIn, R.tOut, i, even ? "#c8262a" : "#1f8a3c");
    wedge(R.tOut, R.dIn, i, even ? "#151515" : "#efe2c0");
    wedge(R.dIn, R.dOut, i, even ? "#c8262a" : "#1f8a3c");
  }
  g.fillStyle = "#1f8a3c";
  g.beginPath();
  g.arc(C, C, R.outer * k, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#c8262a";
  g.beginPath();
  g.arc(C, C, R.bull * k, 0, Math.PI * 2);
  g.fill();
  // wire
  g.strokeStyle = "#b9b9b9";
  g.lineWidth = 1.2;
  for (const r of [R.outer, R.tIn, R.tOut, R.dIn, R.dOut]) {
    g.beginPath();
    g.arc(C, C, r * k, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 20; i++) {
    const a = ((i * 18 - 9 - 90) * Math.PI) / 180;
    g.beginPath();
    g.moveTo(C + Math.cos(a) * R.outer * k, C + Math.sin(a) * R.outer * k);
    g.lineTo(C + Math.cos(a) * R.dOut * k, C + Math.sin(a) * R.dOut * k);
    g.stroke();
  }
  // numbers
  g.fillStyle = "#f4f4f4";
  g.font = `bold ${Math.round(S * 0.055)}px sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let i = 0; i < 20; i++) {
    const a = ((i * 18 - 90) * Math.PI) / 180;
    const rr = ((R.dOut + BOARD_R) / 2) * k;
    g.fillText(String(SECTORS[i]), C + Math.cos(a) * rr, C + Math.sin(a) * rr);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
