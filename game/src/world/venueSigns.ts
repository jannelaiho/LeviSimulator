import { freeAfterUpload } from "../render/freeAfterUpload";
import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { VenueData } from "../types";
import { LOW_END, TOUCH } from "../ui/device";
import { armsAt, DEPTH, INTO_WALL_M, type SignHold } from "./venueSign/fixings";
import { paintSign, type SignPaint, signLayout } from "./venueSign/paint";
import type { SignMake, VenueSignSpec } from "./venueSign/spec";

const GUTTER = 8;
const ATLAS_W = 2048;
const PX_PER_M = TOUCH || LOW_END ? 90 : 150;

export interface VenueSignPlacement {
  venue: VenueData;
  spec: VenueSignSpec;
  x: number;
  /** The lower edge, so that a taller sign grows upwards, away from the porch. */
  y: number;
  z: number;
  yaw: number;
  /** Metres it has to hang in front of the wall, for a roof edge that comes down over it. */
  out: number;
  on: SignHold["on"];
}
export interface PlacedSign {
  venue: VenueData;
  spec: VenueSignSpec;
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  hold: SignHold;
}

const STEP_M = 0.25;
const OUT_M = 1.5;
/** A door's place is this far in front of its wall. */
export const DOOR_OUT_M = 0.4;

/**
 * The spot nearest the middle of the door where the whole board is clear of walls: along the wall first, then further out.
 * One where both arms end in a wall comes before any other; `walled` says whether there is a wall at a point.
 */
export function signPlace(
  it: Pick<VenueSignPlacement, "x" | "z" | "yaw" | "out">,
  w: number,
  clear: (x: number, z: number) => boolean,
  walled?: (x: number, z: number) => boolean,
): { x: number; z: number; arm: number } {
  const c = Math.cos(it.yaw),
    s = Math.sin(it.yaw);
  const back = DOOR_OUT_M + INTO_WALL_M;
  const [wide, narrow] = armsAt(w);
  const held = (side: number, arm: number) => [side - arm, side + arm].every((t) => walled?.(it.x + t * c - back * s, it.z - t * s - back * c));
  for (const arm of walled ? [wide, narrow, 0] : [0])
    for (let out = it.out; out <= it.out + OUT_M; out += STEP_M)
      for (let k = 0; k * STEP_M <= w / 2; k++)
        for (const side of k ? [k * STEP_M, -k * STEP_M] : [0]) {
          if (arm && !held(side, arm)) continue;
          const x = it.x + side * c + out * s,
            z = it.z - side * s + out * c;
          let free = true;
          for (let t = -w / 2; free && t <= w / 2; t += w / 12) free = clear(x + t * c, z - t * s);
          if (free) return { x, z, arm: arm || wide };
        }
  return { x: it.x + it.out * s, z: it.z + it.out * c, arm: wide };
}

export function placeSign(it: VenueSignPlacement, clear: (x: number, z: number) => boolean, walled: (x: number, z: number) => boolean): PlacedSign {
  const { w, h } = signLayout(it.spec);
  const at = signPlace(it, w, clear, it.on === "wall" ? walled : undefined);
  const dx = at.x - it.x,
    dz = at.z - it.z,
    c = Math.cos(it.yaw),
    s = Math.sin(it.yaw);
  const hold: SignHold =
    it.on === "wall"
      ? { on: "wall", reach: DOOR_OUT_M + dx * s + dz * c, arm: at.arm }
      : it.on === "porch"
        ? { on: "porch", doorX: dz * s - dx * c }
        : { on: "posts" };
  return { venue: it.venue, spec: it.spec, yaw: it.yaw, x: at.x, z: at.z, y: it.y + h / 2, w, h, hold };
}

const LIT: ReadonlySet<SignMake> = new Set(["neon", "box"]);
const NIGHT_LAMP = new THREE.Color("#efd6b4"),
  DAY = new THREE.Color(1, 1, 1),
  NO_POWER = 0.22;

export interface VenueSignMeshes {
  meshes: THREE.Mesh[];
  /** `night` is how dark the sky is, 0 to 1, also in a power cut; `on` is 0 in one. */
  light(night: number, on: number): void;
}

/** The faces of all venue signs: two draws, one for those lit from inside and one for those under a lamp. */
export function venueSignMesh(items: PlacedSign[], paint: SignPaint): VenueSignMeshes {
  const boards = items.map((it) => paintSign(it.spec, it.venue.id, paint, PX_PER_M));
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
  boards.forEach((b, i) => g.drawImage(b, slot[i].x, slot[i].y));
  const sizes = boards.map(({ width: w, height: h }) => ({ width: w, height: h }));
  for (const b of boards) b.width = b.height = 1;
  const map = new THREE.CanvasTexture(atlas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  freeAfterUpload(map);

  const face = (lit: boolean): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> => {
    const pos: number[] = [],
      uv: number[] = [],
      idx: number[] = [];
    items.forEach((it, i) => {
      if (LIT.has(it.spec.make) !== lit) return;
      const b = sizes[i],
        s = slot[i];
      const u0 = s.x / width,
        u1 = (s.x + b.width) / width,
        v0 = 1 - (s.y + b.height) / height,
        v1 = 1 - s.y / height;
      const c = Math.cos(it.yaw),
        sn = Math.sin(it.yaw);
      for (const side of [1, -1]) {
        const base = pos.length / 3;
        const z = side > 0 ? 0 : -DEPTH[it.spec.make];
        for (const [lx, ly] of [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [-0.5, 0.5],
        ]) {
          const X = lx * it.w * side;
          pos.push(it.x + X * c + z * sn, it.y + ly * it.h, it.z - X * sn + z * c);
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
    const mat = new THREE.MeshBasicMaterial({ map, side: THREE.FrontSide, toneMapped: false, fog: true, alphaTest: 0.5 });
    artMaterial("signs", mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = lit ? "venue-signs-lit" : "venue-signs";
    mesh.matrixAutoUpdate = false;
    mesh.userData.venues = items.filter((it) => LIT.has(it.spec.make) === lit).map((it) => it.venue.id);
    return mesh;
  };
  const lit = face(true),
    lamplit = face(false);
  return {
    meshes: [lit, lamplit],
    light(night, on) {
      const power = NO_POWER + (1 - NO_POWER) * on;
      lit.material.color.setScalar(night > 0.5 ? power : 1);
      lamplit.material.color.copy(DAY);
      if (!paint.flat) lamplit.material.color.lerp(NIGHT_LAMP, night);
      if (night > 0.5) lamplit.material.color.multiplyScalar(power);
    },
  };
}
