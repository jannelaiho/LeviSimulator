import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { VenueData } from "../types";

const GUTTER = 8;
const ATLAS_W = 2048;

/** The map says which hotel is the player's; the building does not. */
export const nameOnSign = (name: string): string => name.replace(/\s*\(.*\)$/, "");

export interface VenueSignPlacement {
  venue: VenueData;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Metres it has to hang in front of the wall, for a roof edge that comes down over it. */
  out: number;
}

/** A board with one line of letters: this high in the picture and on the wall. */
export const ONE_LINE_PX = 112;
export const SIGN_H = 1.1;
const STEP_M = 0.25;
const OUT_M = 1.5;

/** The spot nearest the middle of the door where the whole board is clear of walls: along the wall first, then further out. */
export function signPlace(
  it: Pick<VenueSignPlacement, "x" | "z" | "yaw" | "out">,
  w: number,
  clear: (x: number, z: number) => boolean,
): { x: number; z: number } {
  const c = Math.cos(it.yaw),
    s = Math.sin(it.yaw);
  for (let out = it.out; out <= it.out + OUT_M; out += STEP_M)
    for (let k = 0; k * STEP_M <= w / 2; k++)
      for (const side of k ? [k * STEP_M, -k * STEP_M] : [0]) {
        const x = it.x + side * c + out * s,
          z = it.z - side * s + out * c;
        let free = true;
        for (let t = -w / 2; free && t <= w / 2; t += w / 12) free = clear(x + t * c, z - t * s);
        if (free) return { x, z };
      }
  return { x: it.x + it.out * s, z: it.z + it.out * c };
}

export function venueSignMesh(
  items: VenueSignPlacement[],
  drawBoard: (v: VenueData) => HTMLCanvasElement,
  clear: (x: number, z: number) => boolean,
): THREE.Mesh {
  const boards = items.map((it) => drawBoard({ ...it.venue, name: nameOnSign(it.venue.name) }));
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
    const h = (SIGN_H * b.height) / ONE_LINE_PX;
    const rise = (h - SIGN_H) / 2;
    const w = (h * b.width) / b.height;
    const c = Math.cos(it.yaw),
      sn = Math.sin(it.yaw);
    const at = signPlace(it, w, clear);
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      for (const [lx, ly] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ]) {
        const X = lx * w * side;
        pos.push(at.x + X * c, it.y + rise + ly * h, at.z - X * sn);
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
