import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ArtSquare } from "../hooks";
import { INKS } from "./inks";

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

const _m = new THREE.Matrix4();

/** The square has been inventoried. All signs together are two draws. */
export function squareExtras(square: ArtSquare): THREE.Group {
  const faces: THREE.BufferGeometry[] = [],
    frames: THREE.BufferGeometry[] = [];
  const [tx, tz] = square.tree;
  /** Beside a thing at `d` metres, facing whoever walks up to it from outside the square. */
  const put = (kind: Kind, [ox, oz]: readonly [number, number], d: number, turns: number[]) => {
    const out = Math.atan2(ox - tx, oz - tz);
    for (const turn of turns) {
      const x = ox + Math.sin(out + turn) * d,
        z = oz + Math.cos(out + turn) * d;
      const ground = square.stand(x, z);
      if (ground === null) continue;
      const { w, h, up }: Plate = PLATES[kind];
      const row = KINDS.indexOf(kind);
      _m.makeRotationY(out).setPosition(x, ground, z);
      for (const back of [false, true]) {
        const g = new THREE.PlaneGeometry(w, h);
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / KINDS.length);
        if (back) g.rotateY(Math.PI);
        faces.push(g.translate(0, up, back ? -0.017 : 0.017).applyMatrix4(_m));
      }
      frames.push(new THREE.BoxGeometry(w, h, 0.03).translate(0, up, 0).applyMatrix4(_m));
      frames.push(new THREE.BoxGeometry(0.05, up - h / 2, 0.05).translate(0, (up - h / 2) / 2, 0).applyMatrix4(_m));
      return;
    }
  };
  put("tree", [tx, tz], 4.1, [0, 0.5, -0.5, 1, -1, 2, 3]);
  for (const at of square.fires) put("fire", at, 1.1, [1.6, -1.6, 0]);
  if (square.benches[1]) put("bench", square.benches[1], 1.4, [1.6, -1.6]);
  if (square.sculpture) put("sculpture", square.sculpture, 5.6, [2.6, -2.6, 1.6, 0]);
  for (const at of square.snowmen) put("snowman", at, 1.3, [1.6, -1.6]);

  const face = new THREE.MeshLambertMaterial({ map: lettering() });
  face.defines = { KUNTA_RAW: "" };
  const group = new THREE.Group();
  group.name = "kunta-signs";
  if (!faces.length) return group;
  group.add(new THREE.Mesh(mergeGeometries(faces), face), new THREE.Mesh(mergeGeometries(frames), new THREE.MeshLambertMaterial({ color: INKS.concrete })));
  return group;
}
