import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { VenueData } from "../types";

const GUTTER = 8;
const ATLAS_W = 2048;

export interface VenueSignPlacement {
  venue: VenueData;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export function venueSignMesh(items: VenueSignPlacement[], drawBoard: (v: VenueData) => HTMLCanvasElement): THREE.Mesh {
  const boards = items.map((it) => drawBoard(it.venue));
  const order = boards.map((_, i) => i).sort((a, b) => boards[b].height - boards[a].height || boards[b].width - boards[a].width);
  const width = Math.max(ATLAS_W, ...boards.map((b) => b.width + GUTTER * 2));
  const slot: { x: number; y: number }[] = [];
  let cx = GUTTER,
    cy = GUTTER,
    rowH = 0;
  for (const i of order) {
    const b = boards[i];
    if (cx + b.width + GUTTER > width) {
      cx = GUTTER;
      cy += rowH + GUTTER;
      rowH = 0;
    }
    slot[i] = { x: cx, y: cy };
    cx += b.width + GUTTER;
    rowH = Math.max(rowH, b.height);
  }
  const height = Math.ceil((cy + rowH + GUTTER) / 4) * 4;
  const atlas = document.createElement("canvas");
  atlas.width = width;
  atlas.height = height;
  const g = atlas.getContext("2d")!;
  g.fillStyle = "#1a1410";
  g.fillRect(0, 0, width, height);
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const ranges: Record<string, number> = {};
  items.forEach((it, i) => {
    ranges[it.venue.id] = idx.length;
    const b = boards[i];
    const s = slot[i];
    g.drawImage(b, s.x, s.y);
    const u0 = s.x / width,
      u1 = (s.x + b.width) / width,
      v0 = 1 - (s.y + b.height) / height,
      v1 = 1 - s.y / height;
    const h = 1.1;
    const w = (h * b.width) / b.height;
    const c = Math.cos(it.yaw),
      sn = Math.sin(it.yaw);
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      for (const [lx, ly] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ]) {
        const X = lx * w * side;
        pos.push(it.x + X * c, it.y + ly * h, it.z - X * sn);
      }
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false, fog: true });
  artMaterial("signs", mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "venue-signs";
  mesh.matrixAutoUpdate = false;
  mesh.userData.signRanges = ranges;
  return mesh;
}

export function hideVenueSign(root: THREE.Object3D, venueId: string): void {
  const mesh = root.getObjectByName("venue-signs") as THREE.Mesh | undefined;
  const at = mesh?.userData.signRanges?.[venueId];
  if (!mesh || at === undefined) return;
  const index = mesh.geometry.index!;
  for (let k = 0; k < 12; k++) index.setX(at + k, 0);
  index.needsUpdate = true;
}
