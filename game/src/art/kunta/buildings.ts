import * as THREE from "three";
import type { Pt } from "../../types";
import type { Overhang } from "../../world/overhangs";
import type { Builder } from "../../world/roofs";
import type { ArtBend } from "../hooks";
import { INKS } from "./inks";

export const ROOF_SNOW_M = 0.75;
/** People climb roofs where today's look has them, so no roof sinks further than its snow is deep: they stand in snow, not on air. */
const MAX_DROP_M = ROOF_SNOW_M - 0.1;

const EAVES_M = 0.45;
const BOARD_LOW_M = -0.28,
  BOARD_HIGH_M = 0.32,
  SNOW_M = 0.24;
/** A house that is mostly roof, like the chapel, never came before the building committee and keeps it. */
const STEEP = 1.6;
/** Everything that stood on the old roof ends here, inside the new one. */
const BURIED_M = 0.2;
const TRODDEN_M = 0.06;
/** On a level roof the game puts the snow a whole metre up and the parapet half a metre; a pitched one rises more than this. */
const LEVEL_M = 1.05,
  PARAPET_M = 0.56;

const ink = (hex: string) => new THREE.Color(hex);
const BOARDS = [INKS.slush, INKS.concrete, INKS.bark, INKS.navy, INKS.spruce, INKS.slush].map(ink);
const SNOW = ink(INKS.paper);
const SOFFIT = ink(INKS.concrete);

/** The outline moved `d` metres outwards, corners included. Points run so that the outside is on the left of each wall. */
function grown(pts: Pt[], d: number): Pt[] {
  const n = pts.length;
  return pts.map(([x, z], i) => {
    const [ax, az] = pts[(i + n - 1) % n]!,
      [bx, bz] = pts[(i + 1) % n]!;
    const la = Math.hypot(x - ax, z - az) || 1,
      lb = Math.hypot(bx - x, bz - z) || 1;
    const nx = -(z - az) / la,
      nz = (x - ax) / la,
      mx = -(bz - z) / lb,
      mz = (bx - x) / lb;
    const k = d / Math.max(0.5, 1 + nx * mx + nz * mz);
    return [x + (nx + mx) * k, z + (nz + mz) * k];
  });
}

function slab(mesh: Builder, plan: Pt[], top: number, board: THREE.Color): Overhang[] {
  const overhangs: Overhang[] = [];
  const n = plan.length;
  const tris = THREE.ShapeUtils.triangulateShape(
    plan.map(([x, z]) => new THREE.Vector2(x, z)),
    [],
  );
  const level = (dy: number, color: THREE.Color, up: number) => {
    for (const t of tris) {
      const [a, b, c] = t.map((i) => [plan[i]![0], top + dy, plan[i]![1]]) as [number[], number[], number[]];
      mesh.triFacing(a, b, c, color, [0, up, 0]);
    }
  };
  for (let i = 0; i < n; i++) {
    const [ax, az] = plan[i]!,
      [bx, bz] = plan[(i + 1) % n]!;
    const out = [-(bz - az), 0, bx - ax];
    const back = -EAVES_M / (Math.hypot(bx - ax, bz - az) || 1);
    const low = top + BOARD_LOW_M;
    overhangs.push({ edge: [ax, low, az, bx, low, bz], inX: out[0]! * back, inZ: out[2]! * back, thick: BOARD_HIGH_M + SNOW_M - BOARD_LOW_M, icicles: false });
    const band = (lo: number, hi: number, color: THREE.Color) =>
      mesh.quadFacing([ax, top + lo, az], [bx, top + lo, bz], [bx, top + hi, bz], [ax, top + hi, az], color, out);
    band(BOARD_LOW_M, BOARD_HIGH_M, board);
    band(BOARD_HIGH_M, BOARD_HIGH_M + SNOW_M, SNOW);
  }
  level(BOARD_LOW_M, SOFFIT, -1);
  level(BOARD_HIGH_M + SNOW_M, SNOW, 1);
  return overhangs;
}

/** Roofs are taken off and replaced with the flat one the municipality approved in 1974, except where people climb: those only sink as far as the snow allows. */
export function flattenBuilding(points: Pt[], ground: number, top: number, climbed: boolean): ArtBend {
  const x = points.reduce((s, p) => s + p[0], 0) / points.length;
  const z = points.reduce((s, p) => s + p[1], 0) / points.length;
  const board = BOARDS[Math.abs(Math.round(x * 7 + z * 13)) % BOARDS.length]!;
  let steep = false,
    walls = true,
    level = false,
    flat: number[] | null = null;
  const bend: ArtBend = {
    x,
    z,
    split(mesh, from, peak) {
      if (climbed) {
        level = peak - top < LEVEL_M;
        return;
      }
      steep = peak - top > STEEP * (top - ground);
      if (steep) return;
      if (walls) {
        walls = false;
        return;
      }
      flat = mesh.pos;
      mesh.pos.length = mesh.col.length = from * 3;
      mesh.gnd.length = from;
      mesh.uv.length = from * 2;
      const plan = THREE.ShapeUtils.area(points.map(([px, pz]) => new THREE.Vector2(px, pz))) > 0 ? points.slice().reverse() : points;
      bend.overhangs = slab(mesh, grown(plan, EAVES_M), top, board);
      bend.feet = top + BOARD_HIGH_M + SNOW_M - TRODDEN_M;
    },
    move(pos, i) {
      if (climbed) {
        const over = pos[i + 1]! - top;
        if (over <= 0) return;
        if (level) pos[i + 1] = top + (over < MAX_DROP_M ? Math.min(over, PARAPET_M) : over - MAX_DROP_M);
        else pos[i + 1]! -= Math.min(over * 0.87, MAX_DROP_M);
      } else if (!steep && pos !== flat) pos[i + 1] = Math.min(pos[i + 1]!, top + BURIED_M);
    },
  };
  return bend;
}
