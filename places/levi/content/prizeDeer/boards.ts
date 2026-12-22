import * as THREE from "three";
import { artMaterial } from "../../../../game/src/art/hooks";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { earCuts, type EarCuts } from "../../../../game/src/prizeDeer/earmark";
import { rng } from "../../../../game/src/seeded";
import { LOW_END } from "../../../../game/src/ui/device";
import type { Spot } from "../tours/sites";
import { PADDOCK_R } from "../tours/paddock";

/** Sections of the farm's fence with a board, nearest the gate first. */
const SECTIONS = [0, 20, 1, 19, 2, 18, 3, 17];
const FENCE_SECTIONS = 22;
export const BOARDS = SECTIONS.length;

const WIDTH = 1.5;
const HEIGHT = 0.4;
const THICK = 0.035;
const HANGS_AT = 0.84;
const OFF_RAIL = 0.075;
const SNOW_H = 0.035;

const COLUMNS = 2;
const ROWS = BOARDS / COLUMNS;
const W = 512;
const H = 136;
const STRIP = 32;
const SHEET_W = W * COLUMNS;
const SHEET_H = H * ROWS + STRIP;
const SCALE = LOW_END ? 0.5 : 1;

/** As the farm's other signs, so a board can be read in the dark. */
const NIGHT_GLOW = 0.2;

const PINE = "#c9ab7c";
const SAWN = "#a98a5e";
const SNOW = "#eef2f6";
const BURNT = "#24150c";
const SCORCH = "rgba(92, 48, 18, 0.75)";
const PENCIL = "rgba(52, 50, 54, 0.82)";
const STAMPS = "Rockwell, 'Roboto Slab', 'Noto Serif', Georgia, serif";
/** Scripts whose letters stand apart, so each can be struck with its own iron. */
const LOOSE_LETTERS = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}_.-]+$/u;

export interface BoardText {
  /** Null on a reindeer that has no name yet. */
  name: string | null;
  owner: string;
  mark: number;
}

export interface BoardSpot {
  x: number;
  z: number;
}

function plank(g: CanvasRenderingContext2D, mark: number): void {
  const r = rng(mark + 11);
  g.fillStyle = PINE;
  g.fillRect(0, 0, W, H);
  const knot = { x: 60 + r() * (W - 120), y: 20 + r() * (H - 40) };
  g.lineWidth = 1.6;
  for (let i = 0; i < 17; i++) {
    const y = (i + r()) * (H / 17);
    const bend = 14 * Math.exp(-(((y - knot.y) / 26) ** 2)) * Math.sign(y - knot.y || 1);
    g.strokeStyle = `rgba(120, 78, 36, ${0.12 + r() * 0.24})`;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(knot.x - 70, y, knot.x - 26, y + bend, knot.x, y + bend);
    g.bezierCurveTo(knot.x + 26, y + bend, knot.x + 70, y, W, y + (r() - 0.5) * 6);
    g.stroke();
  }
  g.fillStyle = "rgba(104, 62, 28, 0.55)";
  g.beginPath();
  g.ellipse(knot.x, knot.y, 9, 6, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#4b4a48";
  for (const x of [13, W - 13])
    for (const y of [26, H - 26]) {
      g.beginPath();
      g.arc(x, y, 3.6, 0, Math.PI * 2);
      g.fill();
    }
}

/** One edge of an ear from the root to the tip, with its cut. `side` is -1 or 1. */
function edge(side: number, cut: number): [number, number][] {
  const at = (t: number): [number, number] => [side * 20 * Math.sin(Math.PI * (0.13 + 0.87 * t)) ** 0.75, 40 - 80 * t];
  const line: [number, number][] = [];
  const notches = cut === 0 ? [] : cut === 1 ? [0.5] : cut === 2 ? [0.34, 0.62] : [0.46];
  const half = cut === 3 ? 0.1 : 0.055;
  const deep = cut === 3 ? 0.35 : 0.42;
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * 0.9;
    const [x, y] = at(t);
    const notch = notches.find((n) => Math.abs(t - n) < half);
    if (notch === undefined) line.push([x, y]);
    else line.push([x * (cut === 3 ? 1 - deep : 1 - deep * (1 - Math.abs(t - notch) / half)), y]);
  }
  return line;
}

function ear(g: CanvasRenderingContext2D, x: number, lean: number, c: EarCuts): void {
  g.save();
  g.translate(x, H / 2);
  g.rotate(lean);
  const left = edge(-1, c.front);
  const right = edge(1, c.back).reverse();
  const [lx, ly] = left[left.length - 1];
  const [rx, ry] = right[0];
  g.beginPath();
  left.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
  if (c.tip === 0) g.quadraticCurveTo(0, -46, rx, ry);
  else if (c.tip === 1) g.lineTo(rx, ry);
  else if (c.tip === 2) {
    g.lineTo((lx + rx) / 2, ly + 20);
    g.lineTo(rx, ry);
  } else {
    g.lineTo(rx, ry + 18);
  }
  right.forEach(([px, py]) => (c.tip === 3 && py < ry + 18 ? undefined : g.lineTo(px, py)));
  g.stroke();
  g.restore();
}

function burn(g: CanvasRenderingContext2D): void {
  g.shadowColor = SCORCH;
  g.shadowBlur = 7 * SCALE;
  g.fillStyle = g.strokeStyle = BURNT;
}

function letters(g: CanvasRenderingContext2D, text: string, x: number, y: number, room: number, mark: number): void {
  const r = rng(mark + 71);
  let size = 62;
  const gap = 2.5;
  g.font = `700 ${size}px ${STAMPS}`;
  const chars = LOOSE_LETTERS.test(text) ? [...text] : [text];
  const gaps = gap * chars.length;
  const wide = chars.reduce((w, c) => w + g.measureText(c).width, 0);
  if (wide > room - gaps) {
    size *= (room - gaps) / wide;
    g.font = `700 ${size}px ${STAMPS}`;
  }
  for (const c of chars) {
    g.save();
    g.translate(x, y + (r() - 0.5) * size * 0.065);
    g.rotate((r() - 0.5) * 0.05);
    g.globalAlpha = 0.86 + r() * 0.14;
    g.fillText(c, 0, 0);
    g.restore();
    x += g.measureText(c).width + gap;
  }
}

function paint(g: CanvasRenderingContext2D, b: BoardText): void {
  plank(g, b.mark);
  const [left, right] = earCuts(b.mark);
  g.save();
  burn(g);
  g.lineWidth = 4;
  g.lineJoin = "round";
  ear(g, 52, -0.22, left);
  ear(g, 112, 0.22, right);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  if (b.name) letters(g, b.name.toLocaleUpperCase("fi"), 158, 78, W - 158 - 30, b.mark);
  g.restore();
  g.fillStyle = PENCIL;
  g.font = `italic 500 27px ${STAMPS}`;
  g.save();
  g.translate(160, b.name ? 114 : 78);
  g.rotate(-0.012);
  g.fillText(b.name ? b.owner : "no name yet", 0, 0, W - 190);
  g.restore();
}

const strip = (part: number): [number, number] => [(SHEET_W * (part + 0.5)) / 2 / SHEET_W, STRIP / 2 / SHEET_H];

function oneColour(g: THREE.BufferGeometry, part: number): THREE.BufferGeometry {
  const uv = g.getAttribute("uv");
  const [u, v] = strip(part);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return g;
}

function boardGeo(slot: number): THREE.BufferGeometry {
  const wood = oneColour(new THREE.BoxGeometry(WIDTH, HEIGHT, THICK), 0);
  const uv = wood.getAttribute("uv");
  const u0 = (slot % COLUMNS) / COLUMNS;
  const v1 = 1 - (Math.floor(slot / COLUMNS) * H) / SHEET_H;
  const front = 4 * 4;
  const corners = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ];
  corners.forEach(([u, v], i) => uv.setXY(front + i, u0 + u / COLUMNS, v1 - (v * H) / SHEET_H));
  const snow = oneColour(new THREE.BoxGeometry(WIDTH * 0.97, SNOW_H, THICK + 0.03), 1).translate(0, (HEIGHT + SNOW_H) / 2, 0);
  const both = mergeGeometries([wood, snow]);
  wood.dispose();
  snow.dispose();
  return both;
}

/** The name boards on the farm's fence: one mesh and one drawing for all of them. */
export class Boards {
  readonly spots: BoardSpot[] = [];
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private readonly canvas = document.createElement("canvas");
  private readonly texture: THREE.CanvasTexture;
  private readonly shown: string[] = [];
  private readonly perBoard: number;

  constructor(paddock: Spot, heightAt: (x: number, z: number) => number) {
    this.canvas.width = SHEET_W * SCALE;
    this.canvas.height = SHEET_H * SCALE;
    const g = this.canvas.getContext("2d");
    if (g) {
      g.scale(SCALE, SCALE);
      g.fillStyle = SAWN;
      g.fillRect(0, H * ROWS, SHEET_W / 2, STRIP);
      g.fillStyle = SNOW;
      g.fillRect(SHEET_W / 2, H * ROWS, SHEET_W / 2, STRIP);
    }
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const parts = SECTIONS.map((section, slot) => {
      const post = (i: number): THREE.Vector3 => {
        const a = (i / FENCE_SECTIONS) * Math.PI * 2;
        const x = paddock.x + Math.cos(a) * PADDOCK_R;
        const z = paddock.z + Math.sin(a) * PADDOCK_R;
        return new THREE.Vector3(x, heightAt(x, z), z);
      };
      const from = post(section);
      const to = post(section + 1);
      const mid = from.clone().add(to).multiplyScalar(0.5);
      const a = ((section + 0.5) / FENCE_SECTIONS) * Math.PI * 2;
      const right = from.clone().sub(to).normalize();
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const up = out.clone().cross(right).normalize();
      const at = new THREE.Matrix4().makeBasis(right, up, out);
      at.setPosition(mid.x + out.x * OFF_RAIL, mid.y + HANGS_AT, mid.z + out.z * OFF_RAIL);
      this.spots.push({ x: mid.x + out.x * OFF_RAIL, z: mid.z + out.z * OFF_RAIL });
      return boardGeo(slot).applyMatrix4(at);
    });
    const geometry = mergeGeometries(parts);
    this.perBoard = geometry.index!.count / BOARDS;
    for (const p of parts) p.dispose();
    const material = new THREE.MeshLambertMaterial({ map: this.texture, emissive: 0xffffff, emissiveMap: this.texture, emissiveIntensity: NIGHT_GLOW });
    artMaterial("signs", material);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = "prize-deer-boards";
    this.mesh.visible = false;
  }

  show(boards: readonly BoardText[]): void {
    const g = this.canvas.getContext("2d");
    if (!g) return;
    boards.forEach((b, slot) => {
      const key = `${b.name}|${b.owner}|${b.mark}`;
      if (this.shown[slot] === key) return;
      this.shown[slot] = key;
      g.save();
      g.translate((slot % COLUMNS) * W, Math.floor(slot / COLUMNS) * H);
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();
      paint(g, b);
      g.restore();
      this.texture.needsUpdate = true;
    });
    this.mesh.geometry.setDrawRange(0, this.perBoard * boards.length);
    this.mesh.visible = boards.length > 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
  }
}
