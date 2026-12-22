import * as THREE from "three";
import type { BuildingData, BuildingKind } from "../../types";
import { hashStr } from "../../seeded";
import { ATLAS, CELL_M } from "../roofs";
import { rng } from "../util";

const PX = 256;
const SIZE = PX * ATLAS;
const M = PX / CELL_M;
const TIMBER = "#33241b";
const TIMBER_LIT = "#4a3527";
const PAPER = "#d9d3c2";

const PLASTER = ["#efeae0", "#e9e2d2", "#e4ddcf", "#d9c7a2", "#cfc9bd"];
const BOARD = ["#5a4334", "#4b382c", "#6a5a4c", "#7a6d60", "#6b3427", "#3f322a"];

export type Build = "farmhouse" | "inn" | "shop" | "shed";

export function buildOf(bd: BuildingData, area: number): Build {
  if (area < 25) return "shed";
  if (bd.kind === "cabin") return "farmhouse";
  if (bd.kind === "house") return hashStr(bd.id, 71) % 5 < 2 ? "farmhouse" : "inn";
  if (bd.kind === "hotel" || bd.kind === "apartments") return "inn";
  if (bd.kind === "commercial") return hashStr(bd.id, 72) % 3 ? "inn" : "shop";
  return "shop";
}

export function isBoarded(id: string, kind: BuildingKind): boolean {
  const h = hashStr(id, 73) % 10;
  return kind === "cabin" ? h < 7 : kind === "industrial" ? true : h < 5;
}

export function japanWall(id: string, boarded: boolean): string {
  const list = boarded ? BOARD : PLASTER;
  return list[hashStr(id, 74) % list.length];
}

function grain(g: CanvasRenderingContext2D, r: () => number, n: number, tone: string, tall: boolean): void {
  g.fillStyle = tone;
  for (let i = 0; i < n; i++) {
    const l = 20 + r() * 130;
    g.globalAlpha = 0.04 + r() * 0.1;
    g.fillRect(r() * SIZE, r() * SIZE, tall ? 1.5 : l, tall ? l : 1.5);
  }
  g.globalAlpha = 1;
}

function shoji(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, paper: string | CanvasGradient, bar: string, panels: number): void {
  g.fillStyle = paper;
  g.fillRect(x, y, w, h);
  g.fillStyle = bar;
  const pw = w / panels;
  for (let p = 0; p < panels; p++) {
    for (let i = 1; i < 3; i++) g.fillRect(x + p * pw + (pw * i) / 3 - 1, y, 2, h);
    for (let j = 1; j < 4; j++) g.fillRect(x + p * pw, y + (h * j) / 4 - 1, pw, 2);
  }
  for (let p = 0; p <= panels; p++) g.fillRect(x + p * pw - 3, y, 6, h);
  g.fillRect(x, y - 2, w, 5);
  g.fillRect(x, y + h - 4, w, 6);
}

function lattice(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, bar: string): void {
  g.fillStyle = bar;
  for (let s = 0; s <= w; s += 11) g.fillRect(x + s - 2.5, y, 5, h);
  for (const f of [0, 0.5, 1]) g.fillRect(x, y + h * f - 3, w, 6);
}

export function japanTextures(): { boards: THREE.CanvasTexture; logs: THREE.CanvasTexture; emissive: THREE.CanvasTexture; lit: boolean[]; rects: number[][] } {
  const r = rng(1931);
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = c.height = SIZE;
    return c;
  };
  const [cp, cb, ce] = [mk(), mk(), mk()];
  const [p, b, e] = [cp, cb, ce].map((c) => c.getContext("2d")!);
  p.fillStyle = "#f1eee6";
  p.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 500; i++) {
    p.fillStyle = r() < 0.5 ? "rgba(120,100,70,0.025)" : "rgba(255,255,255,0.06)";
    p.beginPath();
    p.ellipse(r() * SIZE, r() * SIZE, 20 + r() * 90, 10 + r() * 50, 0, 0, 7);
    p.fill();
  }
  const lap = 0.21 * M;
  b.fillStyle = "#d2ccc4";
  b.fillRect(0, 0, SIZE, SIZE);
  for (let y = 0; y < SIZE; y += lap) {
    const g = b.createLinearGradient(0, y, 0, y + lap);
    g.addColorStop(0, "#e6e0d8");
    g.addColorStop(0.82, "#b8b0a6");
    g.addColorStop(0.9, "#5c534b");
    g.addColorStop(1, "#4a423b");
    b.fillStyle = g;
    b.fillRect(0, y, SIZE, lap);
  }
  grain(b, r, 2600, "#201610", false);
  for (let x = 0; x < SIZE; x += PX / 4) {
    b.fillStyle = "#8f867c";
    b.fillRect(x - 3, 0, 6, SIZE);
    b.fillStyle = "rgba(20,12,6,0.5)";
    b.fillRect(x + 3, 0, 2, SIZE);
  }
  e.fillStyle = "#000";
  e.fillRect(0, 0, SIZE, SIZE);

  const post = 0.16 * M;
  for (let cy = 0; cy < ATLAS; cy++) {
    const base = SIZE - cy * PX;
    if (cy === 0) {
      p.fillStyle = TIMBER_LIT;
      p.fillRect(PX * 0.98, base - 0.95 * M, SIZE, 0.95 * M);
      p.fillStyle = "rgba(10,6,3,0.55)";
      for (let x = PX; x < SIZE; x += 0.17 * M) p.fillRect(x, base - 0.95 * M, 2, 0.95 * M);
    }
    p.fillStyle = TIMBER;
    p.fillRect(cy ? 0 : PX, base - 0.18 * M, SIZE, 0.2 * M);
    p.fillRect(cy ? 0 : PX, base - 2.45 * M, SIZE, 0.12 * M);
  }
  p.fillStyle = TIMBER;
  for (let cx = 0; cx < ATLAS; cx++) {
    p.fillRect(cx * PX - post / 2, 0, post, SIZE);
    p.fillRect((cx + 0.5) * PX - post / 3, 0, post / 1.5, cx ? SIZE : SIZE - PX);
  }
  p.fillRect(SIZE - post / 2, 0, post / 2, SIZE);
  grain(p, r, 700, "#000", true);

  const lit: boolean[] = new Array(ATLAS * ATLAS).fill(false);
  const rects: number[][] = Array.from({ length: ATLAS * ATLAS }, () => []);
  for (let cy = 0; cy < ATLAS; cy++)
    for (let cx = 0; cx < ATLAS; cx++) {
      if ((!cx && !cy) || r() < 0.1) continue;
      const x0 = cx * PX;
      const base = SIZE - cy * PX;
      const w = (cy ? 2.3 : r() < 0.6 ? 2.1 : 1.3) * M;
      const h = (cy ? 1.5 : 1.25) * M;
      const x = x0 + (PX - w) / 2;
      const sill = (cy ? 0.75 : 1.02) * M;
      const y = base - sill - h;
      const isLit = r() < 0.62;
      lit[cy * ATLAS + cx] = isLit;
      rects[cy * ATLAS + cx].push((x - x0) / M, (x - x0 + w) / M, sill / M, (sill + h) / M);
      const barred = !cy && r() < 0.75;
      for (const g of [p, b]) {
        g.fillStyle = TIMBER;
        g.fillRect(x - 9, y - 9, w + 18, h + 18);
        shoji(g, x, y, w, h, PAPER, g === p ? "#46342a" : "#5d5048", 4);
        if (barred) lattice(g, x, y, w, h, TIMBER);
      }
      e.fillStyle = "#04060a";
      e.fillRect(x, y, w, h);
      if (!isLit) continue;
      const at = x + w * (0.25 + r() * 0.5);
      const glow = e.createRadialGradient(at, y + h * 0.4, 4, at, y + h * 0.5, w * 0.7);
      glow.addColorStop(0, "#ffd79a");
      glow.addColorStop(0.5, "#eda557");
      glow.addColorStop(1, "#a8602a");
      e.globalAlpha = 0.65 + r() * 0.35;
      shoji(e, x, y, w, h, glow, "#1a0c04", 4);
      if (r() < 0.3) {
        e.fillStyle = "rgba(60,24,6,0.6)";
        const px = x + w * (0.2 + r() * 0.6);
        e.beginPath();
        e.ellipse(px, y + h * 0.5, 13, 16, 0, 0, 7);
        e.fill();
        e.fillRect(px - 24, y + h * 0.62, 48, h * 0.38);
      }
      if (barred) lattice(e, x, y, w, h, "#000");
      e.globalAlpha = 1;
    }
  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  return { boards: tex(cp), logs: tex(cb), emissive: tex(ce), lit, rects };
}
