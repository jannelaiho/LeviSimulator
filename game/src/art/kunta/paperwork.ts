import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Pt, VenueData, VenueKind } from "../../types";
import type { ArtVillage } from "../hooks";
import { INKS } from "./inks";
import { formQueue } from "./queue";

const FONT = '"Liberation Sans Narrow", "Arial Narrow", Arial, sans-serif';
const CELL_W = 512,
  CELL_H = 288;

interface Plate {
  w: number;
  h: number;
  /** Height of the middle of the plate above the ground, in metres. */
  up: number;
  head: string[];
  small: string;
}
const PLATES = {
  tree: { w: 1.7, h: 0.95, up: 1.75, head: ["KUUSI"], small: "1 KPL" },
  fire: { w: 0.92, h: 0.6, up: 1.3, head: ["TULI"], small: "LÄHTEE KLO 22" },
  bench: { w: 1.05, h: 0.5, up: 1.35, head: ["ISTUNTO"], small: "JATKUU" },
  sculpture: { w: 1.7, h: 0.9, up: 1.9, head: ["PATSAS ON", "PAIKALLAAN"], small: "" },
  snowman: { w: 1.05, h: 0.56, up: 0.95, head: ["LUMIUKKO"], small: "MÄÄRÄAIKAINEN" },
  queue: { w: 1.05, h: 0.95, up: 1.5, head: ["JONO", "PÄÄTTYY", "TÄHÄN"], small: "" },
  seat: { w: 1.05, h: 0.56, up: 1.35, head: ["PENKKI"], small: "2 HENKILÖÄ" },
  bin: { w: 1.05, h: 0.56, up: 1.45, head: ["ROSKAT"], small: "TIISTAISIN" },
  bus: { w: 1.2, h: 0.62, up: 1.6, head: ["PYSÄKKI"], small: "ODOTUS ULKONA" },
  taxi: { w: 1.2, h: 0.62, up: 1.6, head: ["TAKSI"], small: "ON MUUALLA" },
  bay: { w: 1.2, h: 0.62, up: 1.5, head: ["AUTOT"], small: "PAIKALLAAN" },
  rack: { w: 1.05, h: 0.56, up: 1.5, head: ["SUKSET"], small: "PARITTAIN" },
  lamp: { w: 1.2, h: 0.62, up: 1.5, head: ["LUMI"], small: "KUNNAN OMAISUUTTA" },
  lift: { w: 1.4, h: 0.72, up: 1.8, head: ["HISSI"], small: "KULKEE YLÖS" },
  cannon: { w: 1.2, h: 0.62, up: 1.7, head: ["LUNTA"], small: "LISÄTÄÄN" },
} satisfies Record<string, Plate>;
type Kind = keyof typeof PLATES;
const KINDS = Object.keys(PLATES) as Kind[];

function lettering(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = CELL_W;
  cv.height = CELL_H * KINDS.length;
  const x = cv.getContext("2d")!;
  x.fillStyle = INKS.paper;
  x.fillRect(0, 0, cv.width, cv.height);
  x.fillStyle = x.strokeStyle = INKS.line;
  x.lineWidth = 0.012;
  x.textAlign = "center";
  x.textBaseline = "middle";
  for (const [i, kind] of KINDS.entries()) {
    const { w, h, head, small }: Plate = PLATES[kind];
    x.save();
    x.translate(CELL_W / 2, CELL_H * (i + 0.5));
    x.scale(CELL_W / w, CELL_H / h);
    x.strokeRect(-w / 2 + 0.035, -h / 2 + 0.035, w - 0.07, h - 0.07);
    const lines = [...head.map((t): [string, number] => [t, 1]), ...(small ? [[small, 0.52] as [string, number]] : [])];
    let size = (h - 0.14) / lines.reduce((sum, [, k]) => sum + k * 1.16, 0);
    for (const [t, k] of lines) {
      x.font = `bold 100px ${FONT}`;
      size = Math.min(size, (w - 0.16) / ((x.measureText(t).width / 100) * k));
    }
    let y = -(size * lines.reduce((sum, [, k]) => sum + k * 1.16, 0)) / 2;
    for (const [t, k] of lines) {
      y += size * k * 0.58;
      x.save();
      x.translate(0, y);
      x.scale((size * k) / 100, (size * k) / 100);
      x.fillText(t, 0, 0);
      x.restore();
      y += size * k * 0.58;
    }
    x.restore();
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

interface Rule {
  kind: Kind;
  /** From the middle of the thing to the edge of the plate, sideways and, if it cannot stand beside it, behind. */
  gap: number;
  /** At least this far from the last sign of the same kind, in metres. */
  every: number;
  most: number;
}
/** What the municipality has found worth a sign outside the square, most important first. */
const RULES: Record<string, Rule> = {
  lift: { kind: "lift", gap: 9, every: 120, most: 12 },
  bus: { kind: "bus", gap: 0.8, every: 60, most: 26 },
  taxi: { kind: "taxi", gap: 0.8, every: 60, most: 2 },
  rack: { kind: "rack", gap: 1.9, every: 90, most: 8 },
  cannon: { kind: "cannon", gap: 1.6, every: 260, most: 10 },
  bay: { kind: "bay", gap: 3.2, every: 130, most: 10 },
  bench: { kind: "seat", gap: 1.2, every: 110, most: 10 },
  bin: { kind: "bin", gap: 0.6, every: 110, most: 10 },
  lamp: { kind: "lamp", gap: 0.7, every: 170, most: 8 },
};
/** Two signs closer than this would read as clutter. */
const APART_M = 16;
const POST_M = 0.06;
/** Where a sign may stand, best first: beside the thing, then behind it, away from the road it faces. */
const SPOTS: Pt[] = [
  [1, 0],
  [-1, 0],
  [1, -1],
  [-1, -1],
  [0, -1],
  [1, -2],
  [-1, -2],
  [0, -2],
  [0, -3],
];
const NEAR_VILLAGE_M = 1500;

const _m = new THREE.Matrix4();

class Register {
  readonly put: { kind: Kind; x: number; z: number; yaw: number }[] = [];
  private readonly held: [number, number, number][] = [];
  private readonly faces: THREE.BufferGeometry[] = [];
  private readonly frames: THREE.BufferGeometry[] = [];

  constructor(private readonly village: ArtVillage) {}

  far(x: number, z: number, d: number, kind?: Kind): boolean {
    return this.put.every((p) => (kind && p.kind !== kind) || Math.hypot(p.x - x, p.z - z) >= d);
  }

  /** Keeps ground free for something that arrives later. */
  hold(x: number, z: number, r: number): void {
    this.held.push([x, z, r]);
  }

  place(kind: Kind, x: number, z: number, yaw: number): boolean {
    const { w, h, up }: Plate = PLATES[kind];
    if (!this.village.free(x, z, w / 2) || this.held.some(([hx, hz, r]) => Math.hypot(hx - x, hz - z) < r + w / 2)) return false;
    const ground = this.village.stand(x, z, yaw, w / 2, POST_M, up + h / 2);
    this.put.push({ kind, x, z, yaw });
    const row = KINDS.indexOf(kind);
    _m.makeRotationY(yaw).setPosition(x, ground, z);
    for (const back of [false, true]) {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / KINDS.length);
      if (back) g.rotateY(Math.PI);
      this.faces.push(g.translate(0, up, back ? -0.017 : 0.017).applyMatrix4(_m));
    }
    this.frames.push(new THREE.BoxGeometry(w, h, 0.03).translate(0, up, 0).applyMatrix4(_m));
    this.frames.push(new THREE.BoxGeometry(0.05, up - h / 2 + 0.3, 0.05).translate(0, (up - h / 2 - 0.3) / 2, 0).applyMatrix4(_m));
    return true;
  }

  meshes(): THREE.Mesh[] {
    if (!this.faces.length) return [];
    const face = new THREE.MeshLambertMaterial({ map: lettering() });
    face.defines = { KUNTA_RAW: "" };
    return [
      new THREE.Mesh(mergeGeometries(this.faces), face),
      new THREE.Mesh(mergeGeometries(this.frames), new THREE.MeshLambertMaterial({ color: INKS.concrete })),
    ];
  }
}

function signSquare(village: ArtVillage, signs: Register): void {
  const [tx, tz] = village.tree;
  /** Beside a thing at `d` metres, facing whoever walks up to it from outside the square. */
  const beside = (kind: Kind, [ox, oz]: readonly [number, number], d: number, turns: number[]) => {
    const out = Math.atan2(ox - tx, oz - tz);
    turns.some((turn) => signs.place(kind, ox + Math.sin(out + turn) * d, oz + Math.cos(out + turn) * d, out));
  };
  beside("tree", [tx, tz], 4.6, [0, 0.5, -0.5, 1, -1, 2, 3]);
  for (const at of village.fires) beside("fire", at, 1.4, [1.6, -1.6, 0]);
  if (village.benches[1]) beside("bench", village.benches[1], 1.8, [1.6, -1.6]);
  if (village.sculpture) beside("sculpture", village.sculpture, 6.2, [2.6, -2.6, 2.1, -2.1, 1.6, -1.6, 1, -1, 0]);
  for (const at of village.snowmen) if (signs.far(at[0], at[1], 4, "snowman")) beside("snowman", at, 1.6, [1.6, -1.6]);
}

function signVillage(village: ArtVillage, signs: Register): void {
  const [tx, tz] = village.tree;
  const near = village.things
    .map((t) => ({ t, d: Math.hypot(t.x - tx, t.z - tz) }))
    .filter(({ d }) => d < NEAR_VILLAGE_M)
    .sort((a, b) => a.d - b.d);
  for (const [name, { kind, gap, every, most }] of Object.entries(RULES)) {
    let left = most;
    const d = gap + PLATES[kind].w / 2;
    for (const { t } of near) {
      if (!left) break;
      if (t.kind !== name || !signs.far(t.x, t.z, every, kind)) continue;
      const c = Math.cos(t.yaw),
        s = Math.sin(t.yaw);
      const done = SPOTS.some(([side, front]) => {
        const x = t.x + (side * c + front * s) * d,
          z = t.z + (front * c - side * s) * d;
        return signs.far(x, z, APART_M) && signs.place(kind, x, z, t.yaw);
      });
      if (done) left--;
    }
  }
}

/** Everything in the village has been inventoried. All signs together are two draws. */
export function villageExtras(village: ArtVillage): THREE.Group {
  const group = new THREE.Group();
  group.name = "kunta-signs";
  const signs = new Register(village);
  signSquare(village, signs);
  const line = formQueue(
    village,
    (x, z, yaw) => signs.place("queue", x, z, yaw),
    (x, z, r) => signs.hold(x, z, r),
  );
  if (line) group.add(line);
  signVillage(village, signs);
  group.userData.signs = signs.put;
  group.add(...signs.meshes());
  return group;
}

const BOARD_H = 112,
  LONG_NAME = 24;
const boardFont = (px: number) => `bold ${px}px ${FONT}`;
/** A long name goes on two lines, broken before a bracket or at the space nearest the middle, so that the board fits its wall. */
function linesOf(name: string): string[] {
  if (name.length < LONG_NAME) return [name];
  const aside = name.indexOf(" (");
  if (aside > 0) return [name.slice(0, aside), name.slice(aside + 1)];
  const words = name.split(" ");
  const uneven = (k: number) => Math.abs(words.slice(0, k).join(" ").length - words.slice(k).join(" ").length);
  let cut = 1;
  for (let k = 2; k < words.length; k++) if (uneven(k) < uneven(cut)) cut = k;
  return words.length < 2 ? [name] : [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
}
const BOARDS: Record<VenueKind, [ground: string, letters: string]> = {
  bar: [INKS.wine, INKS.paper],
  club: [INKS.navy, INKS.butter],
  restaurant: [INKS.brick, INKS.paper],
  cafe: [INKS.bark, INKS.butter],
  hotel: [INKS.navy, INKS.paper],
  shop: [INKS.ochre, INKS.line],
  rental: [INKS.spruce, INKS.paper],
  sauna: [INKS.rust, INKS.line],
};

export function venueBoard({ name, kind }: VenueData): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  const x = cv.getContext("2d")!;
  const lines = linesOf(name);
  const font = boardFont(lines.length > 1 ? 46 : 70);
  x.font = font;
  cv.width = Math.ceil(Math.max(...lines.map((t) => x.measureText(t).width))) + 72;
  cv.height = BOARD_H;
  const [ground, letters] = BOARDS[kind] ?? BOARDS.hotel;
  x.fillStyle = ground;
  x.fillRect(0, 0, cv.width, BOARD_H);
  x.strokeStyle = INKS.line;
  x.lineWidth = 6;
  x.strokeRect(3, 3, cv.width - 6, BOARD_H - 6);
  x.font = font;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillStyle = letters;
  for (const [i, t] of lines.entries()) x.fillText(t, cv.width / 2, BOARD_H / 2 + 4 + (i - (lines.length - 1) / 2) * 46);
  return cv;
}
