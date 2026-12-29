import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { canvas, GeoBag, type MatClass, tex } from "../interiors/geo";
import { paintLines } from "../world/signFace";
import { BROKEN, KEPT } from "./limits.ts";
import { type VillageNote, wordsOf } from "./lines";
import type { Pinned } from "./book";

/** Places in the board's own frame: metres, the front towards +z. */
export const FEET = { x: 0, z: 1.55 } as const;
/** Where somebody pinning their own note stands. */
export const PIN_STAND = { x: -1.12, z: 0.64 } as const;
export const FACE = { w: 2.5, h: 1.5, y: 1.62, z: 0.045 } as const;
export const LANTERN = { x: 0, y: 2.62, z: 0.85 } as const;
const POST_X = 1.32;
const SOLIDS = [-1.32, -0.88, -0.44, 0, 0.44, 0.88, 1.32];
const SOLID_R = 0.16;

const PX_W = 1024;
const PX_H = 614;
const HEAD = 104;
const COLUMNS = 4;
const ROWS = 2;
export const SLOTS = COLUMNS * ROWS;

const LOG = "#6f4b30";
const GREY = "#8b8175";
const SNOW = "#eef2f6";
const FONT = '"Trebuchet MS", Arial, sans-serif';
const PAPERS = ["#f3ead2", "#e9efe6", "#f4e2c8", "#e6ebf0"];
const INKS = ["#24324a", "#3a2a22", "#23402f", "#4a2238"];
const TILT = [-0.045, 0.03, 0.055, -0.025, 0.04, -0.05, 0.02, -0.035];

export interface Note {
  text: string;
  by: string;
  mine: boolean;
  state: number;
  lasted: string;
}

let shared: Record<MatClass, THREE.Material> | null = null;
function paint(): Record<MatClass, THREE.Material> {
  if (shared) return shared;
  const solid = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
  const glow = artMaterial("things", new THREE.MeshBasicMaterial({ vertexColors: true }));
  shared = { solid, glow, glass: solid, additive: glow, shade: solid };
  return shared;
}

function woodwork(): THREE.Group {
  const b = new GeoBag();
  const top = FACE.y + FACE.h / 2;
  for (const side of [-1, 1]) {
    b.rod([side * POST_X, -0.3, 0], [side * POST_X, top + 0.3, 0], 0.065, LOG, 8);
    b.sphere(side * POST_X, 0.02, 0, 0.24, SNOW, 8, "solid", 0.45);
    b.sphere(side * POST_X, top + 0.3, 0, 0.1, SNOW, 7, "solid", 0.6);
  }
  for (const y of [FACE.y - FACE.h / 2 - 0.05, top + 0.05]) b.rod([-POST_X - 0.12, y, 0], [POST_X + 0.12, y, 0], 0.05, LOG, 7);
  b.box(0, FACE.y - FACE.h / 2, 0, FACE.w + 0.04, FACE.h, 0.06, GREY);
  b.rod([-POST_X - 0.05, top + 0.115, 0], [POST_X + 0.05, top + 0.115, 0], 0.045, SNOW, 7);
  const { x, y, z } = LANTERN;
  b.rod([x, top + 0.05, 0], [x, y + 0.24, z], 0.02, "#2b2622", 5);
  b.rod([x, y + 0.24, z], [x, y + 0.12, z], 0.006, "#2b2622", 4);
  b.box(x, y - 0.12, z, 0.15, 0.02, 0.15, "#2b2622");
  b.box(x, y - 0.1, z, 0.1, 0.16, 0.1, "#ffd08a", "glow");
  b.cyl(x, y + 0.06, z, 0.1, 0.09, "#2b2622", 4, "solid", 0.15);
  const g = b.build(paint());
  for (const m of g.children) m.castShadow = m.receiveShadow = true;
  return g;
}

/** The player's own note first, then friends', and villagers' in the places that are left. */
export function notesOn(
  mine: Pinned | null,
  nick: string,
  friends: Iterable<Pinned & { who: { nick: string; muted: boolean } }>,
  village: readonly VillageNote[],
  lasted: (s: number) => string,
): Note[] {
  const player = (p: Pinned, by: string, own: boolean): Note => ({
    text: wordsOf(p.kind).short,
    by: p.tries > 1 ? `${by}, try ${p.tries}` : by,
    mine: own,
    state: p.state,
    lasted: lasted(p.held),
  });
  const notes = mine ? [player(mine, nick, true)] : [];
  for (const f of friends) if (notes.length < SLOTS && !f.who.muted) notes.push(player(f, f.who.nick, false));
  for (const v of village) if (notes.length < SLOTS) notes.push({ text: v.text, by: v.by, mine: false, state: v.lasted ? BROKEN : 0, lasted: v.lasted ?? "" });
  return notes;
}

const slotCentre = (i: number): [number, number] => [
  ((i % COLUMNS) + 0.5) * (PX_W / COLUMNS),
  HEAD + (Math.floor(i / COLUMNS) + 0.5) * ((PX_H - HEAD - 12) / ROWS),
];

/** Where a note hangs, in the board's own frame. */
export function noteAt(i: number, out: THREE.Vector3): THREE.Vector3 {
  const [px, py] = slotCentre(i);
  return out.set((px / PX_W - 0.5) * FACE.w, FACE.y + (0.5 - py / PX_H) * FACE.h, FACE.z);
}

function drawPlanks(g: CanvasRenderingContext2D): void {
  g.fillStyle = "#8f8474";
  g.fillRect(0, 0, PX_W, PX_H);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const y = (PX_H / n) * i;
    g.fillStyle = i % 2 ? "#00000014" : "#ffffff10";
    g.fillRect(0, y, PX_W, PX_H / n);
    g.fillStyle = "#3b322a";
    g.fillRect(0, y - 2, PX_W, 4);
    g.strokeStyle = "#5a4f4350";
    g.lineWidth = 2;
    for (let k = 1; k < 4; k++) {
      const v = y + (PX_H / n) * (k / 4);
      g.beginPath();
      g.moveTo(0, v);
      g.bezierCurveTo(PX_W * 0.3, v + 6 * Math.sin(i * 3 + k), PX_W * 0.6, v - 7 * Math.cos(i + k * 2), PX_W, v);
      g.stroke();
    }
  }
}

function drawNote(g: CanvasRenderingContext2D, n: Note, i: number): void {
  const [x, y] = slotCentre(i);
  const [w, h] = [PX_W / COLUMNS - 26, (PX_H - HEAD) / ROWS - 28];
  const ink = INKS[(i * 3 + 1) % INKS.length];
  g.save();
  g.translate(x, y);
  g.rotate(TILT[i % TILT.length]);
  g.fillStyle = "#2a221b66";
  g.fillRect(-w / 2 + 5, -h / 2 + 7, w, h);
  g.fillStyle = n.mine ? "#fff6d8" : PAPERS[i % PAPERS.length];
  g.fillRect(-w / 2, -h / 2, w, h);
  g.globalAlpha = n.state === BROKEN ? 0.62 : 1;
  paintLines(g, { x: -w / 2 + 14, y: -h / 2 + 24, w: w - 28, h: h - 112 }, [{ text: n.text, px: 44, color: ink, bold: true }], FONT);
  paintLines(g, { x: -w / 2 + 12, y: h / 2 - 90, w: w - 24, h: 42 }, [{ text: n.by, px: 34, color: ink, bold: true }], FONT);
  g.globalAlpha = 1;
  if (n.state === BROKEN) {
    g.strokeStyle = "#b3261e";
    g.lineWidth = 9;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(-w / 2 + 16, h / 2 - 84);
    g.lineTo(w / 2 - 16, -h / 2 + 34);
    g.stroke();
  }
  if (n.state !== 0)
    paintLines(
      g,
      { x: -w / 2 + 10, y: h / 2 - 46, w: w - 20, h: 38 },
      [{ text: n.state === KEPT ? "Kept a whole day" : `Lasted ${n.lasted}`, px: 30, color: n.state === KEPT ? "#1d6b3a" : "#b3261e", bold: true }],
      FONT,
    );
  g.fillStyle = n.mine ? "#c22f26" : "#4a4d50";
  g.beginPath();
  g.arc(0, -h / 2 + 14, 9, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

export class PromiseBoard {
  readonly group = new THREE.Group();
  private readonly g: CanvasRenderingContext2D;
  private readonly map: THREE.CanvasTexture;
  private readonly face: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;

  constructor() {
    this.group.name = "new-year-promises";
    const [c, g] = canvas(PX_W, PX_H);
    this.g = g;
    this.map = tex(c);
    const mat = new THREE.MeshLambertMaterial({ map: this.map, emissive: 0xffffff, emissiveMap: this.map, emissiveIntensity: 0.34 });
    this.face = new THREE.Mesh(new THREE.PlaneGeometry(FACE.w, FACE.h), artMaterial("signs", mat));
    this.face.position.set(0, FACE.y, FACE.z);
    this.group.add(woodwork(), this.face);
  }

  /** The board's solids in the world as `setThinSolids` takes them, for a board at `x`, `z` turned by `yaw`. */
  static solids(x: number, z: number, yaw: number): number[] {
    return SOLIDS.flatMap((lx) => [x + lx * Math.cos(yaw), z - lx * Math.sin(yaw), SOLID_R, 0, 0]);
  }

  draw(notes: readonly Note[]): void {
    const { g } = this;
    drawPlanks(g);
    paintLines(g, { x: 20, y: 10, w: PX_W - 40, h: HEAD - 16 }, [{ text: "New Year's promises", px: 76, color: "#fbf3df", bold: true }], FONT);
    notes.forEach((n, i) => drawNote(g, n, i));
    this.map.needsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.map.dispose();
    this.face.material.dispose();
    this.group.removeFromParent();
  }
}
