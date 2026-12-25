import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { drawFiltered } from "../canvasFilter";
import { GeoBag, type MatClass } from "../interiors/geo";
import { subjectOf, WANTED_TIMES } from "./rules";

const W = 576;
const H = 768;
const CASE_W = 1.14;
const CASE_H = 1.52;
const CASE_Y = 0.74;
const PIC = { x: 30, y: 246, w: 516, h: 282 } as const;
export const PRINT_W = 344;
export const PRINT_H = 188;

const PAPER = "#ebe5d6";
const INK = "#23211f";
const SERIF = 'Georgia, "Times New Roman", serif';
const NARROW = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const FELT = "#46554b";
const STEEL = "#8b9194";
const FRAME = "#5a4433";
const RED = "#a3312a";
const SNOW = "#e9eef3";

export interface FrontPage {
  key: string;
  title: string;
  by: string;
  print: HTMLCanvasElement;
}

/** The middle of the picture on screen as the paper prints it: small, grey, a little too dark. */
export function newsPrint(gl: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = PRINT_W;
  c.height = PRINT_H;
  const g = c.getContext("2d")!;
  const w = Math.min(gl.width, (gl.height * PRINT_W) / PRINT_H);
  const h = (w * PRINT_H) / PRINT_W;
  drawFiltered(g, "grayscale(1) contrast(1.2) brightness(1.15)", gl, [(gl.width - w) / 2, (gl.height - h) / 2, w, h], [0, 0, PRINT_W, PRINT_H]);
  return c;
}

function headline(g: CanvasRenderingContext2D, text: string): void {
  const words = text.split(" ");
  let px = 62;
  let rows: string[] = [];
  for (; px > 30; px -= 4) {
    g.font = `bold ${px}px ${SERIF}`;
    rows = [""];
    for (const w of words) {
      const longer = rows[rows.length - 1] ? `${rows[rows.length - 1]} ${w}` : w;
      if (g.measureText(longer).width <= PIC.w) rows[rows.length - 1] = longer;
      else rows.push(w);
    }
    if (rows.length * px <= 116 && rows.every((r) => g.measureText(r).width <= PIC.w)) break;
  }
  const top = 176 - ((rows.length - 1) * px) / 2;
  rows.forEach((r, i) => g.fillText(r, PIC.x, top + i * px, PIC.w));
}

function columns(g: CanvasRenderingContext2D, y: number, bottom: number): void {
  g.fillStyle = "rgba(35,33,31,.42)";
  const w = (PIC.w - 28) / 3;
  for (let c = 0; c < 3; c++)
    for (let i = 0, at = y; at < bottom; i++, at += 9) {
      const last = (i + c * 2) % 6 === 5;
      g.fillRect(PIC.x + c * (w + 14), at, last ? w * 0.55 : w, 3);
    }
}

function draw(g: CanvasRenderingContext2D, front: FrontPage | null, wanted: string): void {
  g.fillStyle = FELT;
  g.fillRect(0, 0, W, H);
  g.fillStyle = PAPER;
  g.fillRect(14, 12, W - 28, 592);
  g.fillStyle = INK;
  g.textBaseline = "middle";
  g.textAlign = "center";
  g.font = `bold 64px ${SERIF}`;
  g.fillText("Sirkan Sanomat", W / 2, 58, PIC.w);
  g.fillRect(PIC.x, 98, PIC.w, 3);
  g.fillRect(PIC.x, 104, PIC.w, 1);
  g.textAlign = "left";
  headline(g, front ? subjectOf(front.key, front.title).headline : "No picture today either");
  if (front) {
    g.drawImage(front.print, PIC.x, PIC.y, PIC.w, PIC.h);
    g.globalCompositeOperation = "multiply";
    g.fillStyle = PAPER;
    g.fillRect(PIC.x, PIC.y, PIC.w, PIC.h);
    g.globalCompositeOperation = "source-over";
  } else {
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.strokeRect(PIC.x + 1, PIC.y + 1, PIC.w - 2, PIC.h - 2);
  }
  g.fillStyle = INK;
  g.font = `italic 22px ${SERIF}`;
  g.fillText(front ? `Picture: ${front.by}` : "Picture: missing", PIC.x, PIC.y + PIC.h + 18, PIC.w);
  columns(g, PIC.y + PIC.h + 38, 594);
  g.fillStyle = "#f7f4ec";
  g.fillRect(14, 616, W - 28, 140);
  g.fillStyle = RED;
  g.fillRect(14, 616, W - 28, 52);
  g.textAlign = "center";
  g.fillStyle = "#f7f4ec";
  g.font = `bold 37px ${NARROW}`;
  g.fillText(`WE BUY PICTURES · TODAY ×${WANTED_TIMES}`, W / 2, 644, W - 60);
  g.fillStyle = INK;
  g.font = `bold 62px ${NARROW}`;
  g.fillText(wanted.toUpperCase(), W / 2, 715, W - 60);
}

let mats: Record<MatClass, THREE.Material> | null = null;
function materials(): Record<MatClass, THREE.Material> {
  if (mats) return mats;
  const solid = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
  mats = { solid, glow: solid, glass: solid, additive: solid, shade: solid };
  return mats;
}

export const standSolid = (at: { x: number; z: number; yaw: number }): number[] => [at.x, at.z, 0.65, 0.12, at.yaw];

export class NewsStand {
  readonly group = new THREE.Group();
  private readonly canvas = document.createElement("canvas");
  private readonly tex: THREE.CanvasTexture;
  private readonly page: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;

  constructor(x: number, y: number, z: number, yaw: number) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const b = new GeoBag();
    const top = CASE_Y + CASE_H;
    for (const side of [-1, 1]) {
      b.box(side * 0.64, -0.4, 0, 0.06, top + 0.5, 0.06, STEEL);
      b.box(side * (CASE_W / 2 + 0.02), CASE_Y - 0.04, 0.02, 0.05, CASE_H + 0.08, 0.14, FRAME);
    }
    b.box(0, CASE_Y - 0.04, -0.03, CASE_W + 0.08, CASE_H + 0.08, 0.03, FRAME);
    b.box(0, CASE_Y - 0.05, 0.02, CASE_W + 0.09, 0.05, 0.14, FRAME);
    b.box(0, top, 0.02, CASE_W + 0.09, 0.07, 0.16, FRAME);
    b.box(0, top + 0.07, 0.03, CASE_W + 0.16, 0.025, 0.26, STEEL);
    b.box(0, top + 0.095, 0.03, CASE_W + 0.12, 0.09, 0.23, SNOW);
    b.box(0, CASE_Y - 0.4, 0.05, 0.42, 0.3, 0.16, RED);
    b.box(0, CASE_Y - 0.1, 0.06, 0.46, 0.03, 0.2, STEEL);
    b.box(0, CASE_Y - 0.2, 0.131, 0.28, 0.025, 0.006, INK);
    const face = artMaterial("signs", new THREE.MeshLambertMaterial({ map: this.tex, emissiveMap: this.tex, emissive: "#ffffff", emissiveIntensity: 0.45 }));
    this.page = new THREE.Mesh(new THREE.PlaneGeometry(CASE_W, CASE_H), face as THREE.MeshLambertMaterial);
    this.page.position.set(0, CASE_Y + CASE_H / 2, 0.012);
    this.group.add(b.build(materials()), this.page);
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    this.group.name = "news-stand";
  }

  show(front: FrontPage | null, wanted: string): void {
    const g = this.canvas.getContext("2d");
    if (g) draw(g, front, wanted);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.page.material.dispose();
    this.tex.dispose();
  }
}
