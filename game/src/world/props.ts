// Street furniture and ski-resort clutter, placed procedurally (and deterministically) from features.json:
import { hiDetail } from "../render/quality";
import { place as snowPlace } from "../place";
import { placeLooks } from "./looksProps";
import { propsRegistry } from "./propsRegistry";
export { propsRegistry };
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { flameMaterial, flameQuad, tickFlames } from "./flame";
import { type ArtSquare, artMaterial, artModel, artValue } from "../art/hooks";
import { litSpruces } from "./litSpruces";
import type { LiftData, PisteData, RoadData, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import type { DoorInfo, Town } from "./town";
import type { KeepClear } from "./keepClear";
import { VILLAGE } from "./town";
import { type GlowMap, type GlowUniforms, type LightSource, applyGlow, DEAD_LIGHT, haloTexture } from "./lights";
import {
  C,
  Chunked,
  deferredMeshes,
  type MeshBuilder,
  PAINT,
  Proto,
  atlasQuad,
  box,
  cyl,
  deform,
  place,
  placeTilted,
  rod,
  sphere,
  type Part,
  vertexSlice,
} from "./mesh";
import { dirBoardPx, STREET_NAMES, buildSignAtlas, labelKey, type SignAtlas } from "./signs";
import { dirBoards, liftText, realSignLabels, servedPistes } from "./realSigns";
import { runLabel } from "./runLabels";
import { distSqToSegment, polylineLength, rng, walkPolyline } from "./util";
import {
  carVariant,
  N_CAR_STYLES,
  N_CAR_VARIANTS,
  paintForVariant,
  parkedParts,
  placedWheelParts,
  ROLE_HEX,
  vehicleShape,
  type ShapeKind,
} from "../drive/vehicleLook";
import { type SnowFoot, snowFoot, snowLook, snowShell } from "../drive/snowShell";
import { applyFlagCloth, clothQuad, flagDepthMaterial, hookFlagMesh } from "../render/flagCloth";
import { registerPoleFlag, setFlagSimMaterial } from "../render/flagSim";
import { BUDGET } from "../render/budget";
import { SM_BOARD_H, SM_H, SM_PIN, SM_W, drawSlopeMapSliced, slopeMapTexture, slopeMapView, type SlopeMapView } from "./slopeMap";
import { onPrefs, prefs } from "../ui/prefs";
import { LOW_END } from "../ui/device";
import { addThinPole, NO_OWNER, takenOwner, thinPoles } from "./thinSolids";
import { isSolid, solidToWalkers, standsSolid } from "./walkerSolids";
import { addSeat } from "./seats";
import { dressOpenYards, type YardKit } from "./openYards/dress";
import { lanternLiteProto } from "./openYards/protos";
import { inMarket } from "./marketArea";
import { distToPolyline, nearestDir } from "./polyline";
import { featureAnchor } from "../place/anchors";
import { yardProtoKit } from "./yards";
import { distToWalkway, isWalkwayRoad, WALKWAY_HALF_W, WALKWAY_SIGN, walkways } from "./walkways";
import { registerHeat } from "./heat";
import { xcNet } from "../sim/xcTrack";
import { onTowLine, nearLiftEnd, underLift } from "./liftShapes";
import { CK, SNOWMAN } from "../sim/climbShape";
import { isVirtualStop, stopKerb } from "./busStopKerb";
import { COUNTER_LEAN_M, COUNTER_REACH_M, interactionSpots, makeSpot, ANY_FACING, liftStation } from "./spots";
import { ParkingGroup } from "../render/parking";
import { dist2 } from "../sim/dist";
import { FAR_PROPS, type FarTier } from "./farTris";
import { OFF_MAP, type KnockKind, type TakeableKind } from "./propsTypes";
export type { KnockKind, TakeableKind } from "./propsTypes";
const PAD_DECK = 0.075;
/** Off the board's own face (0.05): less than a centimetre between them flickers from far away. */
const SIGN_FACE_M = 0.062;
const BOOTH_HALF_M = 1.25;

const CHUNK = 300;
const NEAR_CHUNK = 100;
const SMALL_CHUNK = 150;
const NEAR_RANGE = 520;
const FAR_RANGE = 1400;
const BANK_RANGE = 850;
export const YARD_CHUNK = 60;
export const YARD_RANGE_LOW = 70;
export const YARD_SHOW_LOW = YARD_RANGE_LOW + YARD_CHUNK * Math.SQRT1_2;
const SNOW = C("#eef3fa");
const SNOW2 = C("#dfe7f1");
const WOOD = C("#5e4230");
const DARKWOOD = C("#3b2a1e");
const METAL = C("#3a3f46");
const STEEL = C("#9aa1a8");
const BLACK = C("#16181b");

const WALKWAY_LANTERN_M = 7;
const CAR_KINDS: ReadonlySet<TakeableKind> = new Set(["car", "van", "pickup", "mound"]);
const CAR_IN_BAY_M = 1.5;
const POST_TO_BAY_M = 3.6;
/** Half the width and half the length of what a thing beside it must keep clear of. */
const VEHICLE_HALF_M: Partial<Record<TakeableKind, readonly [number, number]>> = {
  car: [1, 2.5],
  van: [1, 2.5],
  pickup: [1, 2.5],
  mound: [1, 2.5],
  snowmobile: [0.55, 1.5],
};
const FENCE_HALF_M = 1.3;
const RACK_HALF_M = 1.6;
const RACK_MOVES_M = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.5, -1.5];
const PORCH_POST_M = 1.6;
const BASKET_HALF_M = 0.45;
const TORCH_HALF_M = 0.4;
const CAR_COLORS = [
  "#ececec",
  "#f2f2ee",
  "#e4e6e8",
  "#c9ccd1",
  "#b0b4ba",
  "#9a9ea4",
  "#6b7176",
  "#4a4f55",
  "#2a2c30",
  "#17181b",
  "#1f2a44",
  "#2b3f66",
  "#9e2020",
  "#3b5e3a",
  "#c8c2b2",
];
const RENTAL_COLORS = ["#ececec", "#f2f2ee", "#c9ccd1", "#b0b4ba", "#8a9099"];
const STYLE_W = [0.17, 0.3, 0.5, 0.63, 0.73, 0.83, 0.94, 1];
const STYLE_W_HOTEL = [0.12, 0.2, 0.28, 0.75, 0.87, 0.97, 0.99, 1];
const GEAR_COLORS = ["#e8452e", "#1f6fd1", "#f2c200", "#111111", "#e8e8e8", "#2bb673", "#ff4fa3", "#7b3fbf", "#ff8a00", "#14b8c8"];

/** A copy whose triangles share their equal corners: the same picture in half the memory. */
function sharedCorners(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const bare = new THREE.BufferGeometry();
  for (const name of ["position", "normal"]) bare.setAttribute(name, g.getAttribute(name));
  return mergeVertices(bare);
}

function shapeProto(kind: ShapeKind, variant = 1, detailed = false): Proto {
  const sh = vehicleShape(kind, variant, true);
  const all = [...sh.parts, ...placedWheelParts(sh, 0)];
  const src = detailed ? all : parkedParts(all, BUDGET.on);
  const parts: Part[] = src.map((p) =>
    artValue("parkedPart", {
      geo: (BUDGET.on ? sharedCorners(p.geo) : p.geo.clone()).rotateY(Math.PI),
      color: p.role === "paint" ? PAINT : new THREE.Color(ROLE_HEX[p.role]),
      role: p.role,
    }),
  );
  return new Proto(parts);
}
const carProtos = new Map<string, Proto>();
function carProto(kind: "car" | "van" | "pickup", paint?: THREE.Color, detailed = false): Proto {
  const v = kind !== "car" ? 1 : carVariant("#" + (paint ?? C("#c9ccd1")).getHexString()) % N_CAR_VARIANTS;
  const k = kind + v + (detailed ? "-trim" : "");
  let p = carProtos.get(k);
  if (!p) carProtos.set(k, (p = shapeProto(kind, v, detailed)));
  return p;
}

const snowedInProtos = new Map<string, { proto: Proto; foot: SnowFoot }>();
function snowedInProto(hex: string, id: number): { proto: Proto; foot: SnowFoot } {
  const variant = carVariant(hex) % N_CAR_VARIANTS;
  const look = snowLook(hex, id);
  const key = `${variant}:${look}`;
  const hit = snowedInProtos.get(key);
  if (hit) return hit;
  const shell = snowShell("car", variant, look, BUDGET.on, false)!;
  const parts: Part[] = [{ geo: shell.geo.rotateY(Math.PI), color: SNOW, vertexColors: true }];
  for (const h of shell.hints)
    parts.push({ geo: h.geo.rotateY(Math.PI), color: h.role === "paint" ? PAINT : h.role === "snow" ? SNOW : new THREE.Color(ROLE_HEX[h.role]) });
  const foot = snowFoot("car", variant, look)!;
  for (let k = 0; k < foot.grid.h.length; k++) foot.grid.h[k] += PAD_DECK;
  foot.top += PAD_DECK;
  const out = { proto: new Proto(parts), foot };
  snowedInProtos.set(key, out);
  return out;
}

function heaterPostProto(): Proto {
  return new Proto([
    { geo: box(0.12, 1.0, 0.12, 0, 0.5, 0), color: C("#6a6e74") },
    { geo: box(0.22, 0.28, 0.14, 0, 1.08, 0), color: C("#2f3338") },
    { geo: box(0.24, 0.06, 0.17, 0, 1.25, 0), color: SNOW },
  ]);
}

function benchProto(fur: boolean, frost = false): Proto {
  const WOOD2 = C("#6b4c36");
  const IRON = C("#24272b");
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const parts: Part[] = [];
  if (frost) {
    parts.push({ geo: sphere(1, 12, 5).scale(0.89, 0.052, 0.067).translate(0, 0.86, -0.293), color: SNOW });
    for (const x of [-0.74, 0.74]) {
      parts.push({ geo: sphere(1, 8, 4).scale(0.054, 0.028, 0.21).translate(x, 0.694, -0.03), color: SNOW });
    }
  }
  for (const [i, z] of [-0.16, 0, 0.16].entries()) parts.push({ geo: box(1.72, 0.035, 0.125, 0, 0.462, z), color: i % 2 ? WOOD2 : WOOD });
  for (const [i, y] of [0.66, 0.8].entries())
    parts.push({
      geo: box(1.72, 0.105, 0.03, 0, 0, 0)
        .rotateX(-0.18)
        .translate(0, y, -0.25 - (y - 0.6) * 0.18),
      color: i % 2 ? WOOD : WOOD2,
    });
  for (const sx of [-0.74, 0.74]) {
    parts.push({ geo: rod(V(sx, 0, 0.2), V(sx, 0.45, 0.18), 0.025, 5), color: IRON });
    parts.push({ geo: rod(V(sx, 0, -0.18), V(sx, 0.45, -0.2), 0.025, 5), color: IRON });
    parts.push({ geo: rod(V(sx, 0.45, -0.2), V(sx, 0.9, -0.32), 0.022, 5), color: IRON });
    parts.push({ geo: box(0.05, 0.04, 0.46, sx, 0.43, 0), color: IRON });
    parts.push({ geo: rod(V(sx, 0.45, 0.18), V(sx, 0.66, 0.16), 0.02, 5), color: IRON });
    parts.push({ geo: box(0.07, 0.035, 0.44, sx, 0.67, -0.02), color: WOOD });
    for (const z of [0.2, -0.18]) parts.push({ geo: box(0.09, 0.02, 0.09, sx, 0.01, z), color: IRON });
  }
  if (fur) {
    parts.push({
      geo: deform(sphere(1, 8, 4), (v) => v.set(v.x * 0.42, Math.max(v.y, 0) * 0.07, v.z * 0.26)).translate(-0.36, 0.49, 0.02),
      color: C("#8b7762"),
    });
    parts.push({ geo: deform(sphere(1, 8, 4), (v) => v.set(v.x * 0.42, Math.max(v.y, 0) * 0.07, v.z * 0.26)).translate(0.4, 0.49, 0.02), color: C("#d9d1c3") });
  } else {
    parts.push({ geo: deform(sphere(1, 10, 4), (v) => v.set(v.x * 0.72, Math.max(v.y, 0) * 0.06, v.z * 0.2)).translate(0, 0.48, 0.0), color: SNOW });
    parts.push({ geo: box(1.6, 0.05, 0.07, 0, 0.87, -0.29), color: SNOW });
    for (const sx of [-0.74, 0.74]) parts.push({ geo: box(0.08, 0.04, 0.4, sx, 0.705, -0.02), color: SNOW });
  }
  return new Proto(parts);
}

function binProto(): Proto {
  const GREEN = C("#2c4f37");
  const DARK = C("#1d2023");
  return new Proto([
    { geo: cyl(0.035, 0.035, 1.12, 6, 0, 0.56, -0.26), color: METAL },
    { geo: cyl(0.09, 0.09, 0.02, 8, 0, 0.01, -0.26), color: METAL },
    { geo: box(0.06, 0.08, 0.06, 0, 0.9, -0.22), color: METAL },
    { geo: box(0.06, 0.08, 0.06, 0, 0.55, -0.22), color: METAL },
    { geo: cyl(0.225, 0.2, 0.58, 14, 0, 0.72, 0), color: GREEN },
    { geo: cyl(0.232, 0.232, 0.05, 14, 0, 0.42, 0), color: DARK },
    { geo: cyl(0.235, 0.235, 0.045, 14, 0, 1.02, 0), color: STEEL },
    { geo: deform(sphere(0.25, 12, 5), (v) => v.set(v.x, Math.max(v.y, 0) * 0.62, v.z)).translate(0, 1.04, 0), color: GREEN },
    { geo: box(0.26, 0.09, 0.04, 0, 1.1, 0.2).rotateX(0), color: BLACK },
    { geo: deform(sphere(0.2, 10, 4), (v) => v.set(v.x, Math.max(v.y, 0) * 0.45, v.z)).translate(0, 1.18, -0.02), color: SNOW },
  ]);
}

function molokProto(): Proto {
  return new Proto([
    { geo: cyl(0.78, 0.78, 1.15, 12, 0, 0.55, 0), color: C("#5b4030") },
    { geo: cyl(0.82, 0.82, 0.12, 12, 0, 1.16, 0), color: C("#2b2d30") },
    { geo: deform(sphere(0.8, 12, 5), (v) => v.set(v.x, Math.max(v.y, 0) * 0.3, v.z)).translate(0, 1.2, 0), color: SNOW },
  ]);
}

function busShelterProto(): Proto {
  const glass = C("#40566a");
  const frame = C("#2a2e33");
  return new Proto([
    ...[-1.6, 1.6].flatMap((x) => [-0.7, 0.7].map((z) => ({ geo: box(0.08, 2.35, 0.08, x, 1.17, z), color: frame }))),
    { geo: box(3.6, 0.14, 1.8, 0, 2.38, 0), color: frame },
    { geo: deform(sphere(1, 12, 5), (v) => v.set(v.x * 1.82, Math.max(v.y, 0) * 0.26, v.z * 0.92)).translate(0, 2.44, 0), color: SNOW },
    { geo: box(3.2, 1.9, 0.04, 0, 1.25, -0.7), color: glass },
    { geo: box(0.04, 1.9, 1.3, -1.6, 1.25, -0.05), color: glass },
    { geo: box(2.4, 0.06, 0.42, 0, 0.46, -0.42), color: WOOD },
    { geo: box(0.06, 0.44, 0.06, -1.0, 0.22, -0.42), color: frame },
    { geo: box(0.06, 0.44, 0.06, 1.0, 0.22, -0.42), color: frame },
    { geo: deform(sphere(1, 8, 4), (v) => v.set(v.x * 1.9, Math.max(v.y, 0) * 0.35, v.z * 0.5)).translate(0, 0, 1.25), color: SNOW2 },
  ]);
}

function bikeRackProto(): Proto {
  const parts: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const x = -1.4 + i * 0.7;
    const a = new THREE.Vector3(x, -0.1, -0.25),
      b = new THREE.Vector3(x, 0.7, -0.25),
      c = new THREE.Vector3(x, 0.7, 0.25),
      d = new THREE.Vector3(x, -0.1, 0.25);
    parts.push({ geo: rod(a, b, 0.025), color: STEEL }, { geo: rod(b, c, 0.025), color: STEEL }, { geo: rod(c, d, 0.025), color: STEEL });
  }
  parts.push({
    geo: cyl(0.33, 0.33, 0.05, 10)
      .rotateZ(Math.PI / 2)
      .rotateY(Math.PI / 2)
      .translate(0.35, 0.2, -0.55),
    color: BLACK,
  });
  parts.push({ geo: deform(sphere(1, 12, 6), (v) => v.set(v.x * 2.1, Math.max(v.y, -0.2) * 0.52, v.z * 0.85)).translate(0, 0, 0), color: SNOW });
  return new Proto(parts);
}

function skiRackProto(seed: number): Proto {
  const r = rng(seed);
  const parts: Part[] = [
    { geo: box(0.08, 1.4, 0.08, -1.55, 0.7, 0), color: METAL },
    { geo: box(0.08, 1.4, 0.08, 1.55, 0.7, 0), color: METAL },
    { geo: box(3.2, 0.07, 0.09, 0, 1.32, 0), color: METAL },
    { geo: box(3.2, 0.07, 0.3, 0, 0.12, 0.25), color: METAL },
    { geo: box(3.2, 0.04, 0.1, 0, 1.38, 0), color: SNOW },
  ];
  const tilt = new THREE.Matrix4();
  const items: { p0: number; p1: number; board: boolean; lx: number; color: string }[] = [];
  let x = -1.38;
  while (x < 1.4) {
    const board = r() < 0.22;
    const col = C(GEAR_COLORS[Math.floor(r() * GEAR_COLORS.length)]);
    if (r() < 0.12) {
      x += 0.3;
      continue;
    }
    items.push({ p0: parts.length, p1: 0, board, lx: x + (board ? 0.14 : 0.04), color: "#" + col.getHexString() });
    const lean = -0.2 - r() * 0.06;
    const side = (r() - 0.5) * 0.1;
    if (board) {
      tilt
        .makeRotationX(lean)
        .premultiply(new THREE.Matrix4().makeRotationZ(side))
        .setPosition(x + 0.14, 0.78, 0.24);
      parts.push({ geo: box(0.27, 1.5, 0.03).applyMatrix4(tilt), color: col });
      parts.push({ geo: box(0.2, 0.05, 0.14, 0, -0.2, 0.06).applyMatrix4(tilt), color: BLACK });
      x += 0.36;
    } else {
      for (const dx of [0, 0.085]) {
        tilt
          .makeRotationX(lean)
          .premultiply(new THREE.Matrix4().makeRotationZ(side))
          .setPosition(x + dx, 0.9, 0.22);
        parts.push({ geo: box(0.07, 1.78, 0.025).applyMatrix4(tilt), color: col });
      }
      if (r() < 0.6) {
        tilt.makeRotationX(lean * 0.8).setPosition(x + 0.2, 0.7, 0.2);
        parts.push({ geo: box(0.025, 1.3, 0.025).applyMatrix4(tilt), color: C("#aab0b8") });
        x += 0.07;
      }
      x += 0.26;
    }
    items[items.length - 1].p1 = parts.length;
  }
  const vstart: number[] = [0];
  for (const pt of parts) vstart.push(vstart[vstart.length - 1] + pt.geo.getAttribute("position").count);
  return Object.assign(new Proto(parts), {
    rackItems: items.map((it) => ({ v0: vstart[it.p0], vn: vstart[it.p1] - vstart[it.p0], board: it.board, lx: it.lx, color: it.color })),
  });
}

function fireBasketProto(): Proto {
  const parts: Part[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    parts.push({
      geo: rod(new THREE.Vector3(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4), new THREE.Vector3(Math.cos(a) * 0.26, 0.75, Math.sin(a) * 0.26), 0.025),
      color: BLACK,
    });
  }
  parts.push({ geo: cyl(0.4, 0.22, 0.32, 12, 0, 0.88, 0, true), color: C("#2a2420") });
  parts.push({ geo: cyl(0.22, 0.22, 0.02, 8, 0, 0.73, 0), color: C("#2a2420") });
  parts.push({ geo: box(0.55, 0.09, 0.09, 0, 0.95, 0).rotateY(0.5), color: C("#4a2f1c") });
  parts.push({ geo: box(0.55, 0.09, 0.09, 0, 0.97, 0).rotateY(-0.7), color: C("#4a2f1c") });
  parts.push({ geo: cyl(0.3, 0.3, 0.05, 10, 0, 0.92, 0), color: C("#ff5a10") });
  return new Proto(parts);
}

function logCandleProto(): Proto {
  return new Proto([
    { geo: cyl(0.16, 0.18, 0.75, 8, 0, 0.37, 0), color: C("#6a4a30") },
    { geo: cyl(0.165, 0.165, 0.05, 8, 0, 0.76, 0), color: C("#1a1210") },
  ]);
}

function torchProto(): Proto {
  return new Proto([
    { geo: cyl(0.025, 0.035, 1.3, 5, 0, 0.65, 0), color: C("#4a3020") },
    { geo: cyl(0.06, 0.04, 0.16, 6, 0, 1.34, 0), color: C("#1a1410") },
  ]);
}

function kickSledProto(): Proto {
  const seat = C("#8a2a1e");
  return new Proto([
    { geo: box(0.025, 0.03, 2.0, -0.2, 0.02, -0.35), color: STEEL },
    { geo: box(0.025, 0.03, 2.0, 0.2, 0.02, -0.35), color: STEEL },
    { geo: rod(new THREE.Vector3(-0.2, 0.02, 0.62), new THREE.Vector3(-0.2, 0.12, 0.72), 0.015), color: STEEL },
    { geo: rod(new THREE.Vector3(0.2, 0.02, 0.62), new THREE.Vector3(0.2, 0.12, 0.72), 0.015), color: STEEL },
    { geo: rod(new THREE.Vector3(-0.2, 0.02, 0.15), new THREE.Vector3(-0.2, 1.0, -0.05), 0.016), color: STEEL },
    { geo: rod(new THREE.Vector3(0.2, 0.02, 0.15), new THREE.Vector3(0.2, 1.0, -0.05), 0.016), color: STEEL },
    { geo: rod(new THREE.Vector3(-0.2, 0.02, 0.6), new THREE.Vector3(-0.2, 0.5, 0.55), 0.016), color: STEEL },
    { geo: rod(new THREE.Vector3(0.2, 0.02, 0.6), new THREE.Vector3(0.2, 0.5, 0.55), 0.016), color: STEEL },
    { geo: box(0.44, 0.035, 0.42, 0, 0.5, 0.38), color: seat },
    { geo: box(0.44, 0.22, 0.03, 0, 0.62, 0.18), color: seat },
    { geo: box(0.56, 0.035, 0.035, 0, 1.0, -0.05), color: C("#222") },
  ]);
}

function snowmobileProto(): Proto {
  return shapeProto("snowmobile");
}

function sledgeProto(): Proto {
  return new Proto([
    { geo: box(0.5, 0.1, 1.0, 0, 0.05, 0), color: PAINT },
    { geo: box(0.5, 0.22, 0.07).rotateX(-0.3).translate(0, 0.14, 0.52), color: PAINT },
    { geo: box(0.04, 0.08, 1.0, -0.25, 0.1, 0), color: PAINT },
    { geo: box(0.04, 0.08, 1.0, 0.25, 0.1, 0), color: PAINT },
  ]);
}

function snowmanProto(kind: number): Proto {
  const lump = (g: THREE.BufferGeometry, s: number) => {
    const r = rng(s);
    const k: number[] = Array.from({ length: 6 }, () => r());
    return deform(g, (v) => v.multiplyScalar(1 + 0.05 * Math.sin(v.x * 9 + k[0] * 6) * Math.sin(v.z * 7 + k[1] * 6) + 0.03 * Math.sin(v.y * 11 + k[2] * 6)));
  };
  const lean = kind === 1 ? 0.22 : 0;
  const s = kind === 2 ? 0.55 : 1;
  const p: Part[] = [];
  const b = new THREE.Vector3(0, 0.42 * s, 0);
  const m = new THREE.Vector3(kind === 1 ? 0.1 : 0, 1.05 * s, 0);
  const h = kind === 3 ? new THREE.Vector3(0.75, 0.2, 0.35) : new THREE.Vector3(kind === 1 ? 0.3 : 0, 1.58 * s - (kind === 1 ? 0.06 : 0), 0);
  p.push({ geo: lump(sphere(0.5 * s, 8, 5), 1).translate(b.x, b.y, b.z), color: SNOW });
  p.push({ geo: lump(sphere(0.36 * s, 7, 5), 2).translate(m.x, m.y, m.z), color: SNOW });
  p.push({ geo: lump(sphere(0.25 * s, 7, 5), 3).translate(h.x, h.y, h.z), color: SNOW });
  const face = kind === 3 ? new THREE.Vector3(0, -0.2, 1).normalize() : new THREE.Vector3(lean * 0.5, 0, 1).normalize();
  const hr = 0.25 * s;
  p.push({
    geo: new THREE.ConeGeometry(0.04 * s, 0.28 * s, 6)
      .rotateX(Math.PI / 2)
      .translate(h.x + face.x * (hr + 0.1 * s), h.y + face.y * hr, h.z + face.z * (hr + 0.1 * s)),
    color: C("#ff7a12"),
  });
  for (const ex of [-0.08, 0.08]) p.push({ geo: sphere(0.03 * s, 4, 3).translate(h.x + ex * s, h.y + 0.07 * s, h.z + hr * 0.92), color: BLACK });
  for (const by of [0.95, 1.12]) p.push({ geo: sphere(0.035 * s, 4, 3).translate(m.x, by * s, m.z + 0.34 * s), color: BLACK });
  p.push({
    geo: rod(new THREE.Vector3(m.x - 0.3 * s, m.y, 0), new THREE.Vector3(m.x - 0.75 * s, m.y + (kind === 1 ? -0.2 : 0.35) * s, 0.1), 0.02 * s, 4),
    color: C("#4a3020"),
  });
  p.push({ geo: rod(new THREE.Vector3(m.x + 0.3 * s, m.y, 0), new THREE.Vector3(m.x + 0.75 * s, m.y + 0.4 * s, -0.05), 0.02 * s, 4), color: C("#4a3020") });
  if (kind !== 2)
    p.push({
      geo: cyl(0.16 * s, 0.18 * s, 0.22 * s, 8)
        .rotateZ(kind === 1 ? 0.35 : 0.1)
        .translate(h.x + (kind === 1 ? 0.05 : 0), h.y + 0.26 * s, h.z),
      color: kind === 3 ? C("#b11d1d") : BLACK,
    });
  return new Proto(p);
}

function fenceProto(): Proto {
  const wood = C("#6b5844");
  return new Proto([
    { geo: box(0.1, 1.15, 0.1, -1.0, 0.45, 0), color: wood },
    ...[-0.75, -0.35, 0.05, 0.45, 0.85].map((x) => ({ geo: box(0.06, 1.25, 0.06).rotateZ(0.6).translate(x, 0.55, 0.06), color: wood })),
    { geo: box(2.1, 0.07, 0.07, 0, 0.95, -0.04), color: wood },
    { geo: box(2.1, 0.06, 0.12, 0, 1.0, -0.04), color: SNOW },
    { geo: deform(sphere(1, 10, 4), (v) => v.set(v.x * 1.15, Math.max(v.y, 0) * 0.3, v.z * 0.4)), color: SNOW },
  ]);
}

function trailMapProto(): Proto {
  return new Proto([
    { geo: box(0.14, 2.9, 0.14, -1.65, 1.45, 0), color: DARKWOOD },
    { geo: box(0.14, 2.9, 0.14, 1.65, 1.45, 0), color: DARKWOOD },
    { geo: box(3.3, 2.3, 0.1, 0, 1.75, -0.02), color: DARKWOOD },
    { geo: box(3.7, 0.1, 0.9).rotateX(0.12).translate(0, 3.0, 0.1), color: DARKWOOD },
    { geo: deform(sphere(1, 10, 4), (v) => v.set(v.x * 1.85, Math.max(v.y, 0) * 0.22, v.z * 0.45)).translate(0, 3.06, 0.12), color: SNOW },
  ]);
}

function boothProto(): Proto {
  const wall = C("#7a2c20");
  return new Proto([
    { geo: box(2.6, 2.5, 2.2, 0, 1.25, 0), color: wall },
    { geo: box(3.2, 0.16, 2.8, 0, 2.58, 0), color: DARKWOOD },
    { geo: deform(sphere(1, 12, 5), (v) => v.set(v.x * 1.6, Math.max(v.y, 0) * 0.32, v.z * 1.4)).translate(0, 2.64, 0), color: SNOW },
    { geo: box(1.9, 0.08, 0.4, 0, 1.05, 1.28), color: DARKWOOD },
    { geo: box(0.1, 2.5, 0.1, -1.3, 1.25, 1.1), color: DARKWOOD },
    { geo: box(0.1, 2.5, 0.1, 1.3, 1.25, 1.1), color: DARKWOOD },
  ]);
}

function stanchionProto(): Proto {
  return new Proto([
    { geo: cyl(0.03, 0.03, 1.0, 5, 0, 0.5, 0), color: C("#c9ced4") },
    { geo: cyl(0.16, 0.16, 0.04, 8, 0, 0.02, 0), color: C("#2a2e33") },
  ]);
}

function schoolFenceProto(): Proto {
  return new Proto([
    { geo: box(0.05, 1.15, 0.05, -1.25, 0.55, 0), color: C("#d8d8d8") },
    { geo: box(2.5, 0.85, 0.02, 0, 0.6, 0), color: C("#ff6a00") },
  ]);
}

export interface SnowCannon {
  x: number;
  z: number;
  yaw: number;
  sprays: boolean;
}

export function pushFanSpray(out: number[], x: number, groundY: number, z: number, yaw: number): void {
  const fx = Math.sin(yaw),
    fz = Math.cos(yaw);
  out.push(x + fx * 0.75, groundY + 2.15, z + fz * 0.75, fx, fz);
}

function cannonProto(): Proto {
  const yellow = C("#f2c200");
  const parts: Part[] = [
    { geo: box(1.2, 0.14, 1.0, 0, 0.48, 0), color: C("#5a5f66") },
    {
      geo: cyl(0.34, 0.34, 0.16, 10)
        .rotateZ(Math.PI / 2)
        .translate(-0.62, 0.34, 0),
      color: BLACK,
    },
    {
      geo: cyl(0.34, 0.34, 0.16, 10)
        .rotateZ(Math.PI / 2)
        .translate(0.62, 0.34, 0),
      color: BLACK,
    },
    { geo: box(0.16, 1.1, 0.16, 0, 1.05, -0.1), color: C("#5a5f66") },
    {
      geo: cyl(0.58, 0.52, 1.25, 14, 0, 0, 0, true)
        .rotateX(Math.PI / 2 - 0.5)
        .translate(0, 1.75, 0.15),
      color: yellow,
    },
    {
      geo: cyl(0.6, 0.6, 0.1, 14)
        .rotateX(Math.PI / 2 - 0.5)
        .translate(0, 1.75 + Math.sin(0.5) * 0.62, 0.15 + Math.cos(0.5) * 0.62),
      color: C("#2a2a2a"),
    },
    {
      geo: cyl(0.5, 0.5, 0.06, 14)
        .rotateX(Math.PI / 2 - 0.5)
        .translate(0, 1.75 - Math.sin(0.5) * 0.55, 0.15 - Math.cos(0.5) * 0.55),
      color: C("#555"),
    },
    { geo: rod(new THREE.Vector3(0, 0.45, -0.4), new THREE.Vector3(-1.3, 0.05, -1.4), 0.05), color: C("#1f4f8f") },
    { geo: box(0.3, 0.7, 0.3, -1.4, 0.35, -1.5), color: C("#3a6ab0") },
  ];
  return new Proto(parts);
}

function snowPileProto(): Proto {
  const mound = (w: number, h: number, d: number, x: number, y: number, z: number, phase: number) =>
    deform(sphere(1, 10, 4), (v) => {
      const a = Math.atan2(v.z, v.x);
      const edge = 1 + 0.08 * Math.sin(a * 3 + phase) + 0.04 * Math.cos(a * 5 - phase);
      v.set(v.x * w * edge + x, (v.y >= 0 ? v.y * h : v.y * h * 0.78) + y, v.z * d * edge + z);
    });
  return new Proto([
    { geo: mound(1.65, 0.42, 1.8, 0, 0, 0, 0.3), color: SNOW },
    { geo: mound(0.85, 0.3, 0.72, -0.82, -0.03, 0.28, 1.7), color: SNOW },
    { geo: mound(0.72, 0.26, 0.86, 0.72, -0.04, -0.46, 2.8), color: SNOW },
    { geo: mound(0.58, 0.2, 0.62, 0.48, -0.05, 0.9, 4.1), color: SNOW },
  ]);
}

function lanceProto(): Proto {
  return new Proto([
    { geo: rod(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 6.5, 2.4), 0.06, 6), color: C("#c8ccd2") },
    { geo: rod(new THREE.Vector3(-0.6, 0, -0.5), new THREE.Vector3(0, 1.6, 0.6), 0.04, 5), color: C("#8a8f96") },
    { geo: rod(new THREE.Vector3(0.6, 0, -0.5), new THREE.Vector3(0, 1.6, 0.6), 0.04, 5), color: C("#8a8f96") },
    { geo: box(0.2, 0.2, 0.35, 0, 6.5, 2.4), color: C("#2a2a2a") },
    { geo: box(0.3, 0.6, 0.3, 0.5, 0.3, -0.6), color: C("#3a6ab0") },
  ]);
}

function poleProto(h: number, r = 0.04, color = C("#8a9098")): Proto {
  return new Proto([{ geo: cyl(r, r * 1.2, h, 6, 0, h / 2, 0), color }]);
}

function winterSpruce(seed: number): Proto {
  const random = rng(seed);
  const parts: Part[] = [{ geo: cyl(0.09, 0.16, 4.8, 7, 0, 2.2, 0), color: C("#483327") }];
  for (let tier = 0; tier < 13; tier++) {
    const t = tier / 13;
    const width = 1.04 - 0.91 * t;
    const height = 0.86 + t * 4.28;
    const count = 11 - Math.floor(5 * t);
    const phase = random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const angle = phase + ((i + random() * 0.3) * Math.PI * 2) / count;
      const length = width * (0.83 + random() * 0.27);
      const dip = 0.26 + random() * 0.26;
      const y = height + random() * 0.15;
      const fan = (cap: boolean) => {
        const radius = length * (cap ? 0.47 : 0.56);
        return deform(sphere(1, 7, 4), (v) => {
          v.z *= 1 - 0.48 * v.x;
          v.y -= 0.42 * v.x * v.x;
        })
          .scale(radius, width * (cap ? 0.095 : 0.16), width * 0.3)
          .translate(radius * 0.94, cap ? width * 0.135 : 0, 0)
          .rotateZ(-dip)
          .rotateY(angle)
          .translate(0, y, 0);
      };
      parts.push({ geo: fan(false), color: C("#153928").multiplyScalar(0.65 + random() * 0.55) });
      if (random() > 0.18) parts.push({ geo: fan(true), color: SNOW });
    }
  }
  return new Proto(parts);
}

function spruceProto(h: number, seed: number): Proto {
  const r = rng(seed);
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const parts: Part[] = [{ geo: cyl(0.12, 0.18, h * 0.2, 6, 0, h * 0.1, 0), color: C("#3a2a1e") }];
  const tiers = 7;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const rad = h * 0.2 * (1 - f * 0.8);
    const y0 = h * (0.1 + f * 0.72);
    const th = h * (0.29 - f * 0.055);
    const phase = r() * Math.PI * 2;
    const tiltX = (r() - 0.5) * rad * 0.12,
      tiltZ = (r() - 0.5) * rad * 0.12;
    const branch = deform(new THREE.ConeGeometry(rad, th, 11), (v) => {
      const a = Math.atan2(v.z, v.x);
      const edge = Math.max(0, (th / 2 - v.y) / th);
      const uneven = 1 + edge * (0.07 * Math.sin(a * 3 + phase) + 0.04 * Math.cos(a * 5 - phase));
      v.set(v.x * uneven + tiltX * (1 - v.y / (th * 0.5)) * 0.5, v.y - edge * th * (0.04 + 0.02 * Math.sin(a * 2 + phase)), v.z * uneven + tiltZ * edge * 0.5);
    }).translate(0, y0 + th / 2, 0);
    const snow = deform(new THREE.ConeGeometry(rad * 0.76, th * 0.34, 11), (v) => {
      const a = Math.atan2(v.z, v.x);
      const edge = Math.max(0, (th * 0.17 - v.y) / (th * 0.34));
      const uneven = 1 + edge * 0.09 * Math.sin(a * 3 + phase + 1);
      v.set(v.x * uneven, v.y - edge * th * 0.025 * Math.sin(a * 2 + phase), v.z * uneven);
    }).translate(tiltX * 0.35, y0 + th * 0.79, tiltZ * 0.35);
    const green = C("#14301f").multiplyScalar(0.9 + r() * 0.2);
    parts.push({ geo: branch, color: green });
    const boughs = t < 2 ? 4 : 5;
    for (let b = 0; b < boughs; b++) {
      const a = phase + (b / boughs) * Math.PI * 2 + r() * 0.18;
      const bx = Math.cos(a) * rad * (0.7 + r() * 0.16);
      const bz = Math.sin(a) * rad * (0.7 + r() * 0.16);
      const by = y0 + th * (0.08 + r() * 0.08);
      const sy = y0 + th * (0.54 + r() * 0.08);
      dir.set(bx - tiltX * 0.4, by - sy, bz - tiltZ * 0.4);
      const len = dir.length();
      const bough = new THREE.ConeGeometry(rad * (t > 4 ? 0.16 : 0.19), len, 5);
      bough.applyQuaternion(q.setFromUnitVectors(up, dir.normalize())).translate((bx + tiltX * 0.4) / 2, (by + sy) / 2, (bz + tiltZ * 0.4) / 2);
      parts.push({ geo: bough, color: green.clone().multiplyScalar(0.9 + r() * 0.12) });
    }
    parts.push({ geo: snow, color: SNOW });
  }
  return new Proto(parts);
}

const SCULPTURE_BASE = { w: 6.5, d: 8.5 };
function reindeerSculptureProto(): Proto {
  const s = C("#e6eef8");
  const parts: Part[] = [
    { geo: deform(box(SCULPTURE_BASE.w, 1.0, SCULPTURE_BASE.d, 0, 0.45, 0), (v) => v.set(v.x, v.y, v.z)), color: SNOW2 },
    { geo: deform(sphere(1, 14, 10), (v) => v.set(v.x * 1.5, v.y * 1.15, v.z * 2.6)).translate(0, 3.4, 0), color: s },
    { geo: rod(new THREE.Vector3(0, 3.8, 1.8), new THREE.Vector3(0, 5.6, 3.0), 0.55, 10), color: s },
    { geo: deform(sphere(1, 12, 8), (v) => v.set(v.x * 0.6, v.y * 0.6, v.z * 1.15)).translate(0, 5.9, 3.7), color: s },
    { geo: sphere(0.28, 8, 6, 0, 5.75, 4.85), color: C("#d12a2a") },
  ];
  for (const [x, z] of [
    [-0.8, 1.6],
    [0.8, 1.6],
    [-0.8, -1.6],
    [0.8, -1.6],
  ])
    parts.push({ geo: cyl(0.38, 0.45, 2.6, 8, x, 1.5, z), color: s });
  for (const sx of [-1, 1]) {
    const a = new THREE.Vector3(sx * 0.35, 6.4, 3.4),
      b = new THREE.Vector3(sx * 1.1, 7.8, 2.9),
      c = new THREE.Vector3(sx * 1.9, 8.6, 2.2);
    parts.push({ geo: rod(a, b, 0.12), color: s }, { geo: rod(b, c, 0.1), color: s }, { geo: rod(b, new THREE.Vector3(sx * 1.0, 8.7, 3.6), 0.08), color: s });
  }
  return new Proto(parts);
}

function iceBarProto(): Proto {
  const ice = C("#7fc8e8");
  const parts: Part[] = [];
  for (let i = 0; i < 6; i++) parts.push({ geo: box(0.95, 1.1, 0.7, -2.5 + i * 1.0, 0.55, 0), color: ice });
  parts.push({ geo: box(6.2, 0.12, 0.95, 0, 1.16, 0), color: C("#bfe8f8") });
  for (const x of [-3.2, 3.2]) parts.push({ geo: box(0.6, 3.0, 0.6, x, 1.5, -0.6), color: ice });
  parts.push({ geo: box(7.0, 0.5, 0.6, 0, 3.2, -0.6), color: ice });
  return new Proto(parts);
}

interface Circle {
  x: number;
  z: number;
  r: number;
}

interface Bay {
  cx: number;
  cz: number;
  dx: number;
  dz: number;
  nx: number;
  nz: number;
  run: number;
}
interface ParkedCar {
  kind: "car" | "van" | "pickup" | "mound";
  pc: THREE.Color;
  yawJitter: number;
  cable: boolean;
}
const SPARE_HW = 1.05;
const SPARE_HL = 2.7;

class Occupancy {
  private cells = new Map<number, Circle[]>();
  private k(cx: number, cz: number) {
    return cz * 100003 + cx;
  }
  add(x: number, z: number, r: number): void {
    const c = { x, z, r };
    for (let cz = Math.floor((z - r) / 8); cz <= Math.floor((z + r) / 8); cz++)
      for (let cx = Math.floor((x - r) / 8); cx <= Math.floor((x + r) / 8); cx++) {
        const key = this.k(cx, cz);
        const l = this.cells.get(key);
        if (l) l.push(c);
        else this.cells.set(key, [c]);
      }
  }
  hit(x: number, z: number, r: number): boolean {
    for (let cz = Math.floor((z - r) / 8); cz <= Math.floor((z + r) / 8); cz++)
      for (let cx = Math.floor((x - r) / 8); cx <= Math.floor((x + r) / 8); cx++) {
        const l = this.cells.get(this.k(cx, cz));
        if (l) for (const c of l) if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.r + r) ** 2) return true;
      }
    return false;
  }
}

interface PropChunk {
  meshes: THREE.Object3D[];
  cx: number;
  cz: number;
  range: number;
}

export interface PropStats {
  [name: string]: number;
}

export interface Takeable {
  id: number;
  kind: TakeableKind;
  x: number;
  z: number;
  yaw: number;
  color: string;
  rack: number;
}
interface TakeableRec extends Takeable {
  b: MeshBuilder;
  v0: number;
  vn: number;
  obs: number;
  hidden: boolean;
  drawn: boolean;
  saved: Float32Array | null;
}
export interface Knockable {
  id: number;
  kind: KnockKind;
  x: number;
  z: number;
  y: number;
  r: number;
  hw: number;
  yaw: number;
}
export interface KnockedParts {
  parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[];
}
interface KnockRange {
  b: MeshBuilder;
  v0: number;
  vn: number;
  saved: Float32Array | null;
}
interface KnockRec extends Knockable {
  ranges: KnockRange[];
  obs: number[];
  down: boolean;
  lamp: number;
}

interface LiftFrame {
  lift: LiftData;
  bx: number;
  bz: number;
  dx: number;
  dz: number;
  sx: number;
  sz: number;
  yawDown: number;
  big: boolean;
  halfL: number;
  halfW: number;
  lanes: number;
  laneW: number;
  depth: number;
  q0: number;
}

function liftFrame(lift: LiftData): LiftFrame {
  const [bx, bz] = lift.points[0];
  const [cx, cz] = lift.points[1];
  const l = Math.hypot(cx - bx, cz - bz) || 1;
  const dx = (cx - bx) / l,
    dz = (cz - bz) / l;
  const big = lift.type === "gondola" || lift.type === "chair_lift";
  const halfL = lift.type === "gondola" ? 11 : big ? 7 : 2;
  return {
    lift,
    bx,
    bz,
    dx,
    dz,
    sx: -dz,
    sz: dx,
    yawDown: Math.atan2(-dx, -dz),
    big,
    halfL,
    halfW: big ? (lift.type === "gondola" ? 6.2 : 6) : 2.5,
    lanes: big ? 4 : 2,
    laneW: 1.5,
    depth: big ? 12 : 7,
    q0: halfL + 1.5,
  };
}

/** Another lift's riders may pass where a sign would stand. */
const SIGN_TOW_CLEAR_M = 1.1;
const LOW_CABINS_M = 40;
const LANCE_TIP_M = 2.4;
const CANNON_TOP_M = 2.7;
const LANCE_TOP_M = 6.7;
const CANNON_LIFT_CLEAR_M = 4.8;
const CANNON_ASIDE_M = [2, 4, 6, 8, -2, -4];
const CANNON_OFF_COURSE_M = [2, -2, 4, -4, 6, -6, 8, -8, 10, -10, 12, -12, 14, -14];
/** From the middle of the slalom to the middle of a cannon: past the outer poles of the gates, with room to miss one. */
const CANNON_COURSE_CLEAR_M = 9;

export class Props {
  readonly group = new ParkingGroup();
  readonly counts: PropStats = {};
  readonly avoid: number[] = [];
  /** Points along the yard fences. */
  readonly fences: number[] = [];
  readonly slowBanners: number[] = [];
  readonly parkingBays: { x: number; z: number; dx: number; dz: number; nx: number; nz: number }[] = [];
  /** Places by the parking roads where no car was parked, far enough from doors and from the cars beside them. */
  readonly spareBays: { x: number; z: number; yaw: number }[] = [];
  readonly sprays: number[] = [];
  /** x, z and yaw of each snow cannon and lance. */
  readonly cannons: number[] = [];
  readonly fanCannons: SnowCannon[] = [];
  square: [number, number] = [VILLAGE[0], VILLAGE[1]];
  solidMat!: THREE.MeshLambertMaterial;
  bankMat!: THREE.MeshLambertMaterial;
  signMat!: THREE.MeshLambertMaterial;
  private smView: SlopeMapView;
  private sm: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture };
  private mapB: Chunked;
  private pinB: Chunked;
  private mapMat!: THREE.MeshLambertMaterial;
  private pinMat!: THREE.MeshLambertMaterial;
  readonly slopeMaps: { x: number; z: number; yaw: number }[] = [];
  glowMat!: THREE.MeshBasicMaterial;
  private chunks: PropChunk[] = [];
  private xmasMat: THREE.PointsMaterial | null = null;

  private solid: Chunked;
  private far: Chunked;
  private banks: Chunked;
  private glowB: Chunked;
  private signB: Chunked;
  private flameB: Chunked;
  private yardB: Chunked | null;
  private yardSignB: Chunked | null;
  private candleB: Chunked;
  private yardBulbs: Map<number, { pos: number[]; col: number[] }> | null;
  private flagB: Chunked;
  private flagMat!: THREE.MeshLambertMaterial;
  readonly occ = new Occupancy();
  private atlas: SignAtlas;
  private m = new THREE.Matrix4();
  private xmasPos: number[] = [];
  private xmasCol: number[] = [];
  /** While set, what is put down is only numbered: it is not drawn, and its record lies far off the map. */
  private leaveOut = false;
  private lastPut: { b: MeshBuilder; v0: number; p: Proto; x: number; z: number; yaw: number; paint: THREE.Color | null; out: boolean } | null = null;
  private takeRecs: TakeableRec[] = [];
  private knockRecs: KnockRec[] = [];
  private knockPublic: Knockable[] | null = null;
  private kSnap: { x: number; z: number; lens: Map<MeshBuilder, number>; obs: number } | null = null;
  private meshOf = new Map<MeshBuilder, THREE.Mesh>();
  private rackCount = 0;

  constructor(
    private hf: Heightfield,
    private f: WorldFeatures,
    private q: WorldQueries,
    private town: Town,
    private glow: GlowMap,
    private lights: LightSource[],
    glowU: GlowUniforms,
    private keep: KeepClear,
  ) {
    this.group.name = "props";
    const half = hf.half;
    this.solid = new Chunked(NEAR_CHUNK, half, false, false, true);
    this.far = new Chunked(CHUNK, half, false, false, true);
    this.banks = new Chunked(CHUNK, half);
    this.glowB = new Chunked(CHUNK, half, false, false, true);
    this.signB = new Chunked(SMALL_CHUNK, half, true, false, true);
    this.flagB = new Chunked(CHUNK, half, true, true);
    this.yardB = BUDGET.on ? new Chunked(YARD_CHUNK, half, false, false, true) : null;
    this.yardSignB = this.yardB ? new Chunked(YARD_CHUNK, half, true, false, true) : null;
    this.candleB = new Chunked(this.yardB ? YARD_CHUNK : CHUNK, half, false, false, true);
    this.yardBulbs = this.yardB ? new Map() : null;
    this.flameB = new Chunked(CHUNK, half, false, true);
    this.atlas = buildSignAtlas(realSignLabels(f, VILLAGE));
    this.mapB = new Chunked(SMALL_CHUNK, half, true, false, true);
    this.pinB = new Chunked(SMALL_CHUNK, half, true, false, true);
    this.smView = slopeMapView(hf, f);
    this.sm = slopeMapTexture(LOW_END ? 0.5 : 1);

    for (const d of town.doors) this.occ.add(d.x + d.nx * 1.2, d.z + d.nz * 1.2, d.venue ? 1.3 : 1.2);
    for (let i = 0; i < town.dealtLamps.length; i += 2) this.occ.add(town.dealtLamps[i], town.dealtLamps[i + 1], 0.5);
    this.afterDressing.push(() => {
      for (let i = 0; i < town.lamps.length; i += 2) if (town.lamps[i] !== town.dealtLamps[i]) this.occ.add(town.lamps[i], town.lamps[i + 1], 0.5);
    });
    for (const l of f.lifts) {
      if (l.type !== "gondola" && l.type !== "chair_lift") {
        this.occ.add(l.points[0][0], l.points[0][1], 8);
        continue;
      }
      const gondola = l.type === "gondola";
      this.occ.add(l.points[0][0], l.points[0][1], gondola ? 13 : 9.5);
      const n = l.points.length;
      const [tx, tz] = l.points[n - 1];
      const [px, pz] = l.points[n - 2];
      const len = Math.hypot(tx - px, tz - pz) || 1;
      const st = liftStation(l.type);
      const hw = gondola ? 6.2 : 6;
      for (const k of [-1, 1]) {
        const a = k * Math.max(0, st.halfL - hw);
        this.occ.add(tx + ((tx - px) / len) * a, tz + ((tz - pz) / len) * a, hw);
      }
    }

    const t0 = performance.now();
    this.square = this.placeSquare();
    this.placeBusStops();
    this.placeLiftBases();
    this.placeLeviBlackBanner();
    this.placeVenueDressing();
    this.placeParking();
    snowedInProtos.clear();
    if (snowPlace.snow) this.placeSnowbanks();
    this.placeStreetFurniture();
    this.placeYards();
    this.placeSnowCannons();
    this.placeEaveLights();
    this.addLampKnockables();
    placeLooks(this.yardKit(), { group: this.group, lights: this.lights });
    this.yardGlowU = glowU;
    propsRegistry.current = this;
    console.info("[world] props", Math.round(performance.now() - t0), "ms", this.counts);
  }

  private yardGlowU: GlowUniforms | null = null;
  /** The dressing numbers what it places by what is already in the way, so things moved off a road leave their old place only after it. */
  private readonly afterDressing: (() => void)[] = [];
  finishOpenYards(): void {
    const g = this.yardGlowU;
    if (!g) return;
    this.yardGlowU = null;
    dressOpenYards(this.yardKit(true));
    this.placeFellSkiRacks();
    for (const settle of this.afterDressing) settle();
    this.afterDressing.length = 0;
    this.clearEmptyBays();
    this.standHeaterPosts();
    this.lightWalkways();
    this.build(g);
  }

  /** A bay is ploughed only where a car stands; the others lie under the snow. */
  private clearEmptyBays(): void {
    const cars = this.takeRecs.filter((t) => CAR_KINDS.has(t.kind));
    const kept = this.parkingBays.filter((b) => !inMarket(this.square, b.x, b.z) && cars.some((c) => Math.hypot(c.x - b.x, c.z - b.z) < CAR_IN_BAY_M));
    this.parkingBays.length = 0;
    this.parkingBays.push(...kept);
  }

  private readonly heaterPosts: { id: number; x: number; z: number; yaw: number }[] = [];
  /** Numbered at once, but put up only when it is known which bays have a car. */
  private dealHeaterPost(x: number, z: number, yaw: number): void {
    const before = this.leaveOut;
    this.leaveOut = true;
    this.kBegin(x, z);
    this.kEnd("heater", 0.15);
    this.leaveOut = before;
    this.heaterPosts.push({ id: this.knockRecs.length - 1, x, z, yaw });
  }
  private standHeaterPosts(): void {
    for (const { id, x, z, yaw } of this.heaterPosts) {
      if (!this.parkingBays.some((b) => Math.hypot(b.x - x, b.z - z) < POST_TO_BAY_M) || this.inVehicle(x, z, 0.1)) continue;
      this.kBegin(x, z);
      this.put(P.heaterPost, x, z, yaw);
      this.kEnd("heater", 0.15);
      this.knockRecs[id] = { ...this.knockRecs.pop()!, id };
      this.count("heaterPosts");
    }
  }

  private inVehicle(x: number, z: number, gap: number): boolean {
    return this.takeRecs.some((t) => {
      const half = VEHICLE_HALF_M[t.kind];
      const dx = x - t.x,
        dz = z - t.z;
      if (!half || Math.abs(dx) > 4 || Math.abs(dz) > 4) return false;
      const c = Math.cos(t.yaw),
        s = Math.sin(t.yaw);
      return Math.abs(dx * c - dz * s) < half[0] + gap && Math.abs(dx * s + dz * c) < half[1] + gap;
    });
  }

  readonly walkwayLanterns: [number, number][] = [];
  /** Nothing here gets an id of its own, so it comes after everything that is numbered. */
  private lightWalkways(): void {
    const all = walkways(this.f);
    const own = this.f.roads.findIndex((r) => isWalkwayRoad(r.id));
    const kit = this.yardKit(true);
    const stand = standsSolid(lanternLiteProto()),
      glow = yardProtoKit.snowLanternGlow();
    for (const line of all)
      for (const side of [-1, 1])
        walkPolyline(line, WALKWAY_LANTERN_M, 3, (x, z, dx, dz) => {
          const off = side * (WALKWAY_HALF_W + 1.2);
          const px = x - dz * off,
            pz = z + dx * off;
          if (this.q.obstacleNear(px, pz, 0.7) || this.q.nearBuilding(px, pz, 0.7) || this.keep.hit(px, pz, 0.3)) return;
          if (distToWalkway(all, px, pz) < WALKWAY_HALF_W + 0.6 || (this.q.nearestRoad(px, pz, own)?.edge ?? 1) < 0.6) return;
          this.walkwayLanterns.push([px, pz]);
          kit.put(stand, px, pz, 0);
          kit.put(glow, px, pz, 0, { layer: "candle" });
          this.glow.add(px, pz, 2.2, 0.3, { ownPower: true });
          this.count("walkwayLanterns");
        });
    const [start] = all;
    if (!start) return;
    const [tx, tz] = start[start.length - 1];
    let placed = false;
    walkPolyline(start, 4, 10, (x, z, dx, dz) => {
      const px = x + dz * (WALKWAY_HALF_W + 2.2),
        pz = z - dx * (WALKWAY_HALF_W + 2.2);
      if (placed || !this.free(px, pz, 0.4, 0.4)) return;
      placed = true;
      this.put(P.pole(3.0, 0.045), px, pz, 0);
      thinPoles.push(px, pz, 0.05);
      this.fingerBoard(WALKWAY_SIGN, false, px, pz, this.y(px, pz) + 2.75, px + tx - x, pz + tz - z);
      this.count("walkwaySigns");
    });
  }

  private yardKit(dressing = false): YardKit {
    const yardB = dressing ? this.yardB : null;
    return {
      hf: this.hf,
      f: this.f,
      q: this.q,
      doors: this.town.doors,
      occ: this.occ,
      avoid: this.avoid,
      glow: this.glow,
      chimneys: this.town.chimneys,
      lamps: this.town.lamps,
      balconies: this.town.balconies,
      afterDressing: (settle) => this.afterDressing.push(settle),
      fitCar: (halfLength) => this.fitCar(halfLength),
      heaterPost: (x, z, yaw) => this.dealHeaterPost(x, z, yaw),
      leaveOut: (on) => {
        this.leaveOut = on;
      },
      parkingBays: this.parkingBays,
      square: this.square,
      keepOut: [],
      keep: this.keep,
      put: (p, x, z, yaw, o = {}) =>
        this.put(p, x, z, yaw, {
          paint: o.paint,
          s: o.s,
          dy: o.dy,
          builder:
            o.layer === "far"
              ? this.far
              : o.layer === "bank"
                ? this.banks
                : o.layer === "glow"
                  ? this.glowB
                  : o.layer === "candle"
                    ? this.candleB
                    : (yardB ?? undefined),
        }),
      sign: (name, w, h, x, z, y, yaw) =>
        this.signQuad(name, w, h, x, z, y, yaw, false, dressing && this.yardSignB && this.yardB ? { sign: this.yardSignB, solid: this.yardB } : undefined),
      kBegin: (x, z) => this.kBegin(x, z),
      kEnd: (kind, r, yaw, hw) => this.kEnd(kind, r, yaw, hw),
      takeable: (kind, obs) => {
        this.takeable(kind, obs);
      },
      takeRack: () => this.takeRack(),
      widenRack: () => {
        if (this.leaveOut) return;
        const box = this.q.obstacleCount - 1;
        this.afterDressing.push(() => this.q.growBox(box, RACK_HALF_M, 0));
      },
      fire: (x, z, seed) => this.fire(x, z, "basket", seed, false),
      lights: (a, b, warm) => this.xmasString(a, b, 0.38, warm ? WARM : MULTI, 0.22, dressing),
      count: (name, n) => this.count(name, n),
      P: {
        bench: P.benchSnow,
        benchFur: P.benchFur,
        bin: P.bin,
        molok: P.molok,
        bikeRack: P.bikeRack,
        skiRack: P.skiRack,
        kickSled: P.kickSled,
        sledge: P.sledge,
        snowman: P.snowman,
        snowPile: P.snowPile,
        car: (kind, paint) => carProto(kind, paint),
      },
      cars: { colors: CAR_COLORS, styleW: STYLE_W, styleWHotel: STYLE_W_HOTEL, rental: RENTAL_COLORS, padDeck: PAD_DECK },
    };
  }

  private takeable(kind: TakeableKind, hasObstacle: boolean, rack = -1, reserved = -1): TakeableRec | null {
    const lp = this.lastPut;
    if (!lp) return null;
    const rec: TakeableRec = {
      id: reserved >= 0 ? reserved : this.takeRecs.length,
      kind,
      x: lp.out ? OFF_MAP : lp.x,
      z: lp.out ? OFF_MAP : lp.z,
      yaw: lp.yaw,
      color: "#" + (lp.paint ?? C("#c9ccd1")).getHexString(),
      rack,
      b: lp.b,
      v0: lp.v0,
      vn: lp.out ? 0 : lp.p.pos.length / 3,
      obs: hasObstacle ? this.q.obstacleCount : -1,
      hidden: false,
      drawn: true,
      saved: null,
    };
    this.takeRecs[rec.id] = rec;
    if (kind === "kicksled" && !lp.out) solidToWalkers(lp.p, this.m, this.groundAt, takenOwner(rec.id));
    return rec;
  }
  private takeRack(): void {
    const lp = this.lastPut;
    // biome-ignore lint/correctness/noUnsafeOptionalChaining: left as it is; with no lastPut this throws, and changing that is a behaviour change for its own fix
    const items = (lp?.p as Proto & { rackItems?: { v0: number; vn: number; board: boolean; lx: number; color: string }[] }).rackItems;
    if (!lp || !items) return;
    const rack = this.rackCount++;
    const c = Math.cos(lp.yaw),
      s = Math.sin(lp.yaw);
    for (const it of items) {
      this.takeRecs.push({
        id: this.takeRecs.length,
        kind: it.board ? "board" : "skis",
        x: lp.out ? OFF_MAP : lp.x + it.lx * c + 0.22 * s,
        z: lp.out ? OFF_MAP : lp.z - it.lx * s + 0.22 * c,
        yaw: lp.yaw,
        color: it.color,
        rack,
        b: lp.b,
        v0: lp.out ? lp.v0 : lp.v0 + it.v0,
        vn: lp.out ? 0 : it.vn,
        obs: -1,
        hidden: false,
        drawn: true,
        saved: null,
      });
    }
  }
  takeableHidden(id: number): boolean {
    return !!this.takeRecs[id]?.hidden;
  }
  takeables(): readonly Takeable[] {
    return (this.takePublic ??= this.takeRecs.map(({ id, kind, x, z, yaw, color, rack }) => ({ id, kind, x, z, yaw, color, rack })));
  }
  private takePublic: Takeable[] | null = null;
  /** A hidden one no longer stands in anybody's way; it may still be `drawn` for a loose car far away that nobody has moved. */
  setTakeableHidden(id: number, hidden: boolean, drawn = !hidden): void {
    const t = this.takeRecs[id];
    if (!t || (t.hidden === hidden && t.drawn === drawn)) return;
    const mesh = this.meshOf.get(t.b);
    if (!mesh) return;
    if (t.drawn !== drawn) this.drawTakeable(t, mesh, drawn);
    if (t.hidden === hidden) return;
    t.hidden = hidden;
    if (t.obs >= 0) {
      const o = this.q.obstacleAt(t.obs);
      if (o) {
        if (hidden) {
          o.hw0 = o.hw;
          o.hd0 = o.hd;
          o.hw = o.hd = -100;
        } else if (o.hw0 !== undefined) {
          o.hw = o.hw0;
          o.hd = o.hd0 ?? 0;
        }
      }
    }
  }
  /** Every edit of these vertices goes through here: one that names no range would be lost beside one that does. */
  private sendMoved(mesh: THREE.Mesh, pos: THREE.BufferAttribute, { v0, vn }: { v0: number; vn: number }): void {
    pos.addUpdateRange(v0 * 3, vn * 3);
    pos.needsUpdate = true;
    deferredMeshes.resetFar(mesh);
  }
  private drawTakeable(t: TakeableRec, mesh: THREE.Mesh, drawn: boolean): void {
    deferredMeshes.ensure(mesh);
    const attr = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const a = t.v0 * 3,
      n = t.vn * 3;
    if (!drawn) {
      t.saved = arr.slice(a, a + n);
      for (let i = 0; i < n; i += 3) {
        arr[a + i] = t.saved[0];
        arr[a + i + 1] = t.saved[1] - 50;
        arr[a + i + 2] = t.saved[2];
      }
    } else if (t.saved) arr.set(t.saved, a);
    this.sendMoved(mesh, attr, t);
    t.drawn = drawn;
  }

  private kBegin(x: number, z: number): void {
    const lens = new Map<MeshBuilder, number>();
    for (const set of [this.solid, this.far, this.signB]) {
      const b = set.at(x, z);
      lens.set(b, b.count);
    }
    this.kSnap = { x, z, lens, obs: this.q.obstacleCount };
  }
  private kEnd(kind: KnockKind, r: number, yaw = 0, hw = 0): void {
    const sn = this.kSnap;
    this.kSnap = null;
    if (!sn) return;
    const ranges: KnockRange[] = [];
    for (const [b, v0] of sn.lens) {
      const vn = b.count - v0;
      if (vn > 0) ranges.push({ b, v0, vn, saved: null });
    }
    if (!ranges.length && !this.leaveOut) return;
    const [x, z] = this.leaveOut ? [OFF_MAP, OFF_MAP] : [sn.x, sn.z];
    const obs: number[] = [];
    for (let i = sn.obs; i < this.q.obstacleCount; i++) obs.push(i);
    this.knockRecs.push({ id: this.knockRecs.length, kind, x, z, y: this.y(x, z), r, hw, yaw, ranges, obs, down: false, lamp: -1 });
  }
  private addLampKnockables(): void {
    const t = this.town;
    for (let i = 0; i < t.lamps.length / 2; i++) {
      const x = t.lamps[i * 2],
        z = t.lamps[i * 2 + 1];
      this.knockRecs.push({
        id: this.knockRecs.length,
        kind: "lamp",
        x,
        z,
        y: this.y(x, z),
        r: 0.22,
        hw: 0,
        yaw: 0,
        ranges: [],
        obs: [],
        down: false,
        lamp: i,
      });
    }
  }
  knockables(): readonly Knockable[] {
    return (this.knockPublic ??= this.knockRecs.map(({ id, kind, x, z, y, r, hw, yaw }) => ({ id, kind, x, z, y, r, hw, yaw })));
  }
  knockedDown(id: number): boolean {
    return !!this.knockRecs[id]?.down;
  }
  detachKnockable(id: number): KnockedParts | null {
    const k = this.knockRecs[id];
    if (!k || k.down) return null;
    const parts: KnockedParts["parts"] = [];
    if (k.lamp >= 0) {
      const lm = this.town.lampMeshes;
      if (!lm) return null;
      const m = new THREE.Matrix4();
      for (const im of [lm.poles, lm.heads]) {
        im.getMatrixAt(k.lamp, m);
        const geo = im.geometry.clone();
        m.elements[12] = m.elements[13] = m.elements[14] = 0;
        geo.applyMatrix4(m);
        parts.push({ geo, mat: im.material as THREE.Material });
        im.getMatrixAt(k.lamp, m);
        m.makeScale(0, 0, 0);
        im.setMatrixAt(k.lamp, m);
        im.instanceMatrix.needsUpdate = true;
      }
      if (lm.halo) {
        const a = lm.halo.geometry.getAttribute("position") as THREE.BufferAttribute;
        if (k.lamp < a.count) {
          a.setY(k.lamp, a.getY(k.lamp) - 1000);
          a.needsUpdate = true;
        }
      }
    } else {
      for (const rg of k.ranges) {
        const mesh = this.meshOf.get(rg.b);
        if (!mesh) continue;
        deferredMeshes.ensure(mesh);
        const g = deferredMeshes.fullGeometry(mesh);
        const pos = g.getAttribute("position") as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        const nor = g.getAttribute("normal") as THREE.BufferAttribute;
        const col = g.getAttribute("color") as THREE.BufferAttribute | undefined;
        const uv = g.getAttribute("uv") as THREE.BufferAttribute | undefined;
        const index = g.getIndex();
        const lo = rg.v0,
          hi = rg.v0 + rg.vn;
        const ng = new THREE.BufferGeometry();
        const P = new Float32Array(rg.vn * 3);
        for (let i = 0; i < rg.vn; i++) {
          P[i * 3] = arr[(lo + i) * 3] - k.x;
          P[i * 3 + 1] = arr[(lo + i) * 3 + 1] - k.y;
          P[i * 3 + 2] = arr[(lo + i) * 3 + 2] - k.z;
        }
        ng.setAttribute("position", new THREE.BufferAttribute(P, 3));
        ng.setAttribute("normal", vertexSlice(nor, lo, hi));
        if (col) ng.setAttribute("color", vertexSlice(col, lo, hi));
        if (uv) ng.setAttribute("uv", vertexSlice(uv, lo, hi));
        if (index) {
          const idx: number[] = [];
          const ia = index.array;
          for (let t = 0; t < ia.length; t += 3) {
            const a = ia[t];
            if (a < lo || a >= hi) continue;
            idx.push(a - lo, ia[t + 1] - lo, ia[t + 2] - lo);
          }
          ng.setIndex(idx);
        }
        ng.computeBoundingSphere();
        parts.push({ geo: ng, mat: mesh.material as THREE.Material });
        rg.saved = arr.slice(lo * 3, hi * 3);
        for (let i = lo * 3; i < hi * 3; i += 3) {
          arr[i] = rg.saved[0];
          arr[i + 1] = rg.saved[1] - 50;
          arr[i + 2] = rg.saved[2];
        }
        this.sendMoved(mesh, pos, rg);
      }
    }
    if (!parts.length) return null;
    for (const i of k.obs) {
      const o = this.q.obstacleAt(i);
      if (o && o.hw > -50) {
        o.hw0 = o.hw;
        o.hd0 = o.hd;
        o.hw = o.hd = -100;
      }
    }
    k.down = true;
    return { parts };
  }
  restoreKnockable(id: number): void {
    const k = this.knockRecs[id];
    if (!k || !k.down) return;
    k.down = false;
    if (k.lamp >= 0) {
      const lm = this.town.lampMeshes;
      if (!lm) return;
      const m = new THREE.Matrix4().makeRotationY(lm.yaw[k.lamp] ?? 0).setPosition(k.x, k.y, k.z);
      for (const im of [lm.poles, lm.heads]) {
        im.setMatrixAt(k.lamp, m);
        im.instanceMatrix.needsUpdate = true;
      }
      if (lm.halo) {
        const a = lm.halo.geometry.getAttribute("position") as THREE.BufferAttribute;
        if (k.lamp < a.count) {
          a.setY(k.lamp, a.getY(k.lamp) + 1000);
          a.needsUpdate = true;
        }
      }
      return;
    }
    for (const rg of k.ranges) {
      const mesh = this.meshOf.get(rg.b);
      if (!mesh || !rg.saved) continue;
      const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      (pos.array as Float32Array).set(rg.saved, rg.v0 * 3);
      rg.saved = null;
      this.sendMoved(mesh, pos, rg);
      for (const t of this.takeRecs) {
        if (t.drawn || t.b !== rg.b || t.v0 < rg.v0 || t.v0 >= rg.v0 + rg.vn) continue;
        t.hidden = false;
        t.drawn = true;
        t.saved = null;
        this.setTakeableHidden(t.id, true);
      }
    }
    for (const i of k.obs) {
      const o = this.q.obstacleAt(i);
      if (o && o.hw0 !== undefined && o.hw < -50) {
        o.hw = o.hw0;
        o.hd = o.hd0 ?? 0;
      }
    }
  }

  private count(name: string, n = 1): void {
    this.counts[name] = (this.counts[name] ?? 0) + n;
  }
  private readonly groundAt = (x: number, z: number): number => this.hf.heightAt(x, z);
  private y(x: number, z: number): number {
    return this.hf.heightAt(x, z);
  }
  private free(x: number, z: number, r: number, roadMargin = 0.4, allowPiste = false, wallR = r): boolean {
    if (this.occ.hit(x, z, r)) return false;
    if (this.q.nearBuilding(x, z, wallR + 0.3)) return false;
    const rd = this.q.nearestRoad(x, z);
    if (rd && rd.edge < r + roadMargin) return false;
    if (!allowPiste && (this.q.pisteAt(x, z) || this.q.onXc(x, z, r + 1))) return false;
    return true;
  }
  private put(
    p: Proto,
    x: number,
    z: number,
    yaw: number,
    opts: { paint?: THREE.Color; s?: number; dy?: number; builder?: Chunked; extra?: number[] } = {},
  ): void {
    const s = opts.s ?? 1;
    const b = (opts.builder ?? this.solid).at(x, z);
    this.lastPut = { b, v0: b.count, p, x, z, yaw, paint: opts.paint ?? null, out: this.leaveOut };
    if (this.leaveOut) return;
    b.add(p, place(x, this.y(x, z) + (opts.dy ?? 0), z, yaw, s, s, s, this.m), null, opts.paint ?? null, opts.extra);
    if (isSolid(p)) solidToWalkers(p, this.m, this.groundAt, this.kSnap ? this.knockRecs.length : NO_OWNER);
  }
  private signQuad(
    name: string,
    w: number,
    h: number,
    x: number,
    z: number,
    y: number,
    yaw: number,
    doubleSided = true,
    into?: { sign: Chunked; solid: Chunked },
  ): void {
    const rect = this.atlas.rect[name];
    if (!rect) return;
    const b = (into?.sign ?? this.signB).at(x, z);
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    b.add(new Proto([{ geo: atlasQuad(w, h, rect, 0, 0, SIGN_FACE_M), color: C("#ffffff") }], true), place(x, y, z, yaw, 1, 1, 1, this.m));
    if (doubleSided)
      b.add(new Proto([{ geo: atlasQuad(w, h, rect, 0, 0, -SIGN_FACE_M, Math.PI), color: C("#ffffff") }], true), place(x, y, z, yaw, 1, 1, 1, this.m));
    (into?.solid ?? this.solid).at(x, z).add(new Proto([{ geo: box(w + 0.06, h + 0.06, 0.1), color: C("#2a2e33") }]), place(x, y, z, yaw, 1, 1, 1, this.m));
    void c;
    void s;
  }
  private fingerBoard(label: string, brown: boolean, x: number, z: number, y: number, tx: number, tz: number): void {
    const l = Math.hypot(tx - x, tz - z) || 1;
    const ux = (tx - x) / l,
      uz = (tz - z) / l;
    const yaw = Math.atan2(-uz, ux);
    const w = (1.7 * dirBoardPx(label)) / 256,
      h = 0.35,
      ox = w / 2 + 0.05;
    const cx = x + ux * ox,
      cz = z + uz * ox;
    this.signQuad(labelKey.dir(label), w, h, cx, cz, y, yaw);
    const col = C(brown ? "#6b3a1e" : "#1a4ea8");
    const tip = h / Math.SQRT2;
    this.solid.at(cx, cz).add(
      new Proto([
        {
          geo: new THREE.BoxGeometry(tip, tip, 0.06)
            .rotateZ(Math.PI / 4)
            .scale(0.6, 1, 1)
            .translate(w / 2, 0, 0),
          color: col,
        },
      ]),
      place(cx, y, cz, yaw, 1, 1, 1, this.m),
    );
  }

  private placeRealBusStops(): void {
    for (const st of this.f.busStops ?? []) {
      if (isVirtualStop(st.name)) continue;
      const best = stopKerb(this.f.roads, st.x, st.z);
      if (!best) continue;
      const { dx, dz, w, nx, nz } = best;
      const yaw = Math.atan2(-nx, -nz);
      let placedShelter = false;
      if (st.shelter) {
        for (const slide of [0, 4, -4, 8, -8]) {
          const x = best.x + dx * slide,
            z = best.z + dz * slide;
          const sx = x + nx * (w / 2 + 3.2),
            sz = z + nz * (w / 2 + 3.2);
          if (!this.free(sx, sz, 2.2, 0.6, true)) continue;
          this.busShelterAt(sx, sz, yaw);
          this.occ.add(x + nx * (w / 2 + 1), z + nz * (w / 2 + 1), 4.0);
          placedShelter = true;
          break;
        }
      }
      const px = best.signX,
        pz = best.signZ;
      if (!placedShelter && !this.free(px, pz, 0.4, 0.2, true)) continue;
      this.kBegin(px, pz);
      this.put(P.pole(2.9), px, pz, 0);
      this.signQuad("bus", 0.55, 0.55, px, pz, this.y(px, pz) + 2.6, yaw);
      this.kEnd("sign", 0.25);
      this.occ.add(px, pz, 0.6);
      this.count("busStops");
    }
    for (const tx of this.f.taxiStands ?? []) {
      for (const [ox, oz] of [
        [0, 0],
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
        [3, 3],
        [-3, -3],
      ]) {
        const x = tx.x + ox,
          z = tx.z + oz;
        if (!this.free(x, z, 0.4, 0.3, true)) continue;
        const rd = this.q.nearestRoad(x, z);
        const yaw = rd ? Math.atan2(rd.dz, -rd.dx) + Math.PI / 2 : 0;
        this.kBegin(x, z);
        this.put(P.pole(2.9), x, z, 0);
        this.signQuad(labelKey.taxi, 0.6, 0.6, x, z, this.y(x, z) + 2.55, yaw);
        this.kEnd("sign", 0.25);
        this.occ.add(x, z, 0.6);
        this.count("taxiSigns");
        break;
      }
    }
  }

  private busShelterAt(sx: number, sz: number, yaw: number): void {
    this.put(P.busShelter, sx, sz, yaw, { builder: this.far });
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const box2 = (lx: number, lz: number, hw: number, hd: number, h?: number) => this.q.addBox(sx + lx * c + lz * s, sz - lx * s + lz * c, hw, hd, yaw, h);
    box2(0, -0.7, 1.64, 0.06, 2.45);
    box2(-1.6, -0.05, 0.06, 0.7, 2.45);
    box2(1.64, -0.05, 0.06, 0.6, 2.45);
    box2(0, -0.42, 1.2, 0.21, 0.5);
    this.q.addTop(sx, sz, 1.8, 0.9, yaw, 2.55, 5);
    for (const lx of [-1.6, 1.6]) addThinPole(sx + lx * c + 0.7 * s, sz - lx * s + 0.7 * c, 0.05, undefined, true);
    addSeat(`bus:${Math.round(sx)}:${Math.round(sz)}`, sx - 0.47 * s, sz - 0.47 * c, this.y(sx, sz), yaw + Math.PI, 0.49, 2.4);
    this.glowB
      .at(sx, sz)
      .add(new Proto([{ geo: box(0.05, 1.5, 1.1, 1.64, 1.2, -0.05), color: C("#d9e6f0") }]), place(sx, this.y(sx, sz), sz, yaw, 1, 1, 1, this.m));
    this.glow.add(sx, sz, 5, 0.35);
    this.occ.add(sx, sz, 2.6);
    this.avoid.push(sx, sz, 4);
  }

  private slopeMapBoard(x: number, z: number, y: number, yaw: number, wx: number, wz: number): void {
    const w = 3.0,
      h = 2.1,
      vb = 1 - SM_BOARD_H / SM_H;
    this.mapB.at(x, z).add(new Proto([{ geo: atlasQuad(w, h, [0, vb, 1, 1], 0, 0, 0.035), color: C("#ffffff") }], true), place(x, y, z, yaw, 1, 1, 1, this.m));
    this.solid.at(x, z).add(new Proto([{ geo: box(w + 0.06, h + 0.06, 0.05), color: C("#2a2e33") }]), place(x, y, z, yaw, 1, 1, 1, this.m));
    this.slopeMaps.push({ x: wx, z: wz, yaw });
    const [u, v] = this.smView.uv(wx, wz);
    const lx = (u - 0.5) * w,
      ly = ((v - vb) / (1 - vb) - 0.5) * h;
    if (Math.abs(lx) > w / 2 || Math.abs(ly) > h / 2) return;
    const [px, py, pw, ph] = SM_PIN;
    const sw = (pw / SM_W) * w,
      sh = (ph / SM_BOARD_H) * h;
    const rect = [px / SM_W, 1 - (py + ph) / SM_H, (px + pw) / SM_W, 1 - py / SM_H];
    this.pinB
      .at(x, z)
      .add(new Proto([{ geo: atlasQuad(sw, sh, rect, lx, ly + sh / 2, 0.045), color: C("#ffffff") }], true), place(x, y, z, yaw, 1, 1, 1, this.m));
  }
  drawSlopeMap(forestDensity: (x: number, z: number) => number): void {
    const xc = xcNet(this.f).trails;
    let drawn = prefs.shapes;
    let busy = false;
    const draw = () => {
      if (busy) return;
      busy = true;
      drawn = prefs.shapes;
      const inp = { hf: this.hf, f: this.f, view: this.smView, forest: forestDensity, xc, scale: LOW_END ? 0.5 : 1, shapes: drawn };
      drawSlopeMapSliced(this.sm.canvas, inp, (ms) => {
        busy = false;
        this.sm.texture.needsUpdate = true;
        (window as { __slopeMap?: unknown }).__slopeMap = { canvas: this.sm.canvas, boards: this.slopeMaps, ms };
        console.info("[world] slope map board texture", Math.round(ms), "ms main-thread work (time-sliced)");
        if (drawn !== prefs.shapes) draw();
      });
    };
    draw();
    onPrefs(() => drawn !== prefs.shapes && draw());
  }
  private flagCloth(name: string, w: number, h: number, x: number, z: number, y: number, yaw: number): void {
    const rect = this.atlas.rect[name];
    if (!rect) return;
    const b = this.flagB.at(x, z);
    const ex = [x, y, z, yaw];
    place(x, y, z, yaw, 1, 1, 1, this.m);
    b.add(new Proto([{ geo: clothQuad(w, h, rect, 12, 4, w / 2 + 0.02, 0, 0.006), color: C("#ffffff") }], true), this.m, null, null, ex);
    b.add(new Proto([{ geo: clothQuad(w, h, rect, 12, 4, w / 2 + 0.02, 0, -0.006, Math.PI), color: C("#ffffff") }], true), this.m, null, null, ex);
    registerPoleFlag({ kind: "station", x, y, z, yaw, L: w, H: h, u0: 0.02, poleR: 0.05, top: y + 0.8, base: y - 7.2, rect });
  }
  private flame(x: number, y: number, z: number, r: number, h: number, seed: number): void {
    this.flameB
      .at(x, z)
      .add(new Proto([{ geo: flameQuad(r, h), color: C("#ffffff"), vertexColors: true }]), place(x, y, z, 0, 1, 1, 1, this.m), null, null, [x, y, z, seed]);
  }
  private fire(x: number, z: number, kind: "basket" | "candle" | "torch", seed: number, light = true): void {
    const g = this.y(x, z);
    if (kind === "basket") {
      this.put(P.basket(), x, z, seed * 6);
      this.flame(x, g + 0.95, z, 0.3, 0.6 + seed * 0.25, seed);
      this.q.addCircle(x, z, 0.45);
      this.avoid.push(x, z, 1.5);
      this.glow.add(x, z, 6, 0.42, { ownPower: true });
      if (light) this.lights.push({ x, y: g + 1.6, z, color: new THREE.Color("#ff8a3a"), intensity: 45, distance: 14, flicker: true });
      registerHeat({ id: `basket:${Math.round(x * 10)}:${Math.round(z * 10)}`, kind: "basket", x, z, r: 3.6, power: 1, flame: true });
    } else if (kind === "candle") {
      this.put(P.candle(), x, z, seed * 6);
      this.flame(x, g + 0.76, z, 0.17, 0.55 + seed * 0.2, seed);
      this.glow.add(x, z, 4, 0.4, { ownPower: true });
    } else {
      this.put(P.torch(), x, z, seed * 6);
      this.flame(x, g + 1.4, z, 0.09, 0.38, seed);
      this.glow.add(x, z, 3.5, 0.35, { ownPower: true });
    }
    this.occ.add(x, z, kind === "basket" ? 0.8 : 0.4);
    this.count(kind === "basket" ? "fireBaskets" : kind === "candle" ? "logCandles" : "torches");
  }
  private xmasString(a: THREE.Vector3, b: THREE.Vector3, spacing: number, palette: THREE.Color[], sag = 0.12, yard = false): void {
    let pos = this.xmasPos,
      col = this.xmasCol;
    if (yard && this.yardBulbs && this.yardB) {
      const k = this.yardB.key((a.x + b.x) / 2, (a.z + b.z) / 2);
      let l = this.yardBulbs.get(k);
      if (!l) this.yardBulbs.set(k, (l = { pos: [], col: [] }));
      pos = l.pos;
      col = l.col;
    }
    const len = a.distanceTo(b);
    const n = Math.max(2, Math.floor(len / spacing));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const c = palette[i % palette.length];
      pos.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * Math.abs(Math.sin(t * len * 0.9)), a.z + (b.z - a.z) * t);
      col.push(c.r, c.g, c.b);
    }
  }
  private decoratedSpruce(x: number, z: number, h: number, seed: number): void {
    const detailed = hiDetail() && Math.hypot(x - this.square[0], z - this.square[1]) < 200;
    this.put(P.spruce(Math.floor(seed * (detailed ? 4 : 3)), detailed), x, z, seed * 6, { s: h / 5, builder: this.far });
    litSpruces.push(x, z, h);
    const g = this.y(x, z);
    const pal = seed < 0.5 ? WARM : MULTI;
    const turns = 5;
    const pts = Math.floor(h * 18);
    for (let i = 0; i < pts; i++) {
      const t = i / pts;
      const yy = g + h * (0.18 + t * 0.78);
      const rad = h * 0.2 * (1 - t * 0.85) * 1.02 + 0.05;
      const a = t * turns * Math.PI * 2 + seed * 10;
      const c = pal[i % pal.length];
      this.xmasPos.push(x + Math.cos(a) * rad, yy, z + Math.sin(a) * rad);
      this.xmasCol.push(c.r, c.g, c.b);
    }
    this.occ.add(x, z, h * 0.22);
    this.avoid.push(x, z, h * 0.3);
    this.glow.add(x, z, h * 0.8, 0.25);
    thinPoles.push(x, z, h * SPRUCE_SKIRT);
    this.count("decoratedTrees");
  }

  readonly squareSpots: ArtSquare = {
    tree: [0, 0],
    sculpture: null,
    fires: [],
    benches: [],
    snowmen: [],
  };

  private placeSquare(): [number, number] {
    const ZP: [number, number] = [-1345, -1668];
    let best: [number, number] = [ZP[0], ZP[1]],
      bestScore = -1;
    for (let dz = -48; dz <= 48; dz += 3)
      for (let dx = -48; dx <= 48; dx += 3) {
        const x = ZP[0] + dx,
          z = ZP[1] + dz;
        if (this.q.pisteAt(x, z)) continue;
        let clear = 14;
        for (let rr = 2; rr <= 14; rr += 2) {
          let ok = true;
          for (let a = 0; a < 8 && ok; a++) {
            const px = x + Math.cos(a * 0.785) * rr,
              pz = z + Math.sin(a * 0.785) * rr;
            if (this.q.nearBuilding(px, pz, 0.5) || this.q.isOnRoad(px, pz)) ok = false;
          }
          if (!ok) {
            clear = rr - 2;
            break;
          }
        }
        const score = clear - Math.hypot(dx, dz) * 0.06;
        if (score > bestScore) {
          bestScore = score;
          best = [x, z];
        }
      }
    const [x, z] = best;
    const g = this.y(x, z);
    this.put(P.spruce(7, hiDetail()), x, z, 0, { s: 12 / 5, builder: this.far });
    litSpruces.push(x, z, 12);
    const tree = artValue("squareTree", { starY: 12.3, girth: 0.2 });
    this.glowB
      .at(x, z)
      .add(new Proto([{ geo: new THREE.OctahedronGeometry(0.55).translate(0, tree.starY, 0), color: C("#fff2b0") }]), place(x, g, z, 0, 1, 1, 1, this.m));
    this.squareSpots.tree = [x, z];
    const turns = 7;
    for (let i = 0; i < 520; i++) {
      const t = i / 520;
      const rad = 12 * tree.girth * (1 - t * 0.82) + 0.12;
      const a = t * turns * Math.PI * 2;
      const c = MULTI[i % MULTI.length];
      this.xmasPos.push(x + Math.cos(a) * rad, g + 12 * (0.14 + t * 0.8), z + Math.sin(a) * rad);
      this.xmasCol.push(c.r, c.g, c.b);
    }
    this.q.addCircle(x, z, 2.9);
    this.occ.add(x, z, 3.5);
    this.avoid.push(x, z, 6);
    this.glow.add(x, z, 12, 0.65);
    this.lights.push({ x, y: g + 5, z, color: new THREE.Color("#ffd9a0"), intensity: 80, distance: 20 });
    this.count("christmasTree");
    const bench = hiDetail() ? benchProto(true, true) : P.benchFur;
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) + 0.4;
      const fx = x + Math.cos(a) * 6.2,
        fz = z + Math.sin(a) * 6.2;
      if (this.free(fx, fz, 0.6, 0.6)) {
        this.fire(fx, fz, "basket", (i * 0.37) % 1, i < 2);
        this.squareSpots.fires.push([fx, fz]);
      }
      const bx = x + Math.cos(a + 0.6) * 7.5,
        bz = z + Math.sin(a + 0.6) * 7.5;
      if (this.free(bx, bz, 1.0, 0.6)) {
        const yaw = Math.atan2(x - bx, z - bz);
        this.kBegin(bx, bz);
        this.put(bench, bx, bz, yaw);
        this.squareSpots.benches.push([bx, bz]);
        this.q.addBox(bx, bz, 0.9, 0.3, yaw, 0.85);
        this.kEnd("bench", 0.35, yaw, 0.85);
        this.occ.add(bx, bz, 1.0);
        this.count("benches");
      }
    }
    for (const [kind, rad] of [
      ["sculpture", 5],
      ["icebar", 4.5],
    ] as const) {
      let done = false;
      for (let k = 0; k < 40 && !done; k++) {
        const a = k * 2.4,
          d = 14 + k * 0.8;
        const sx = x + Math.cos(a) * d,
          sz = z + Math.sin(a) * d;
        if (!this.free(sx, sz, rad, 1.0)) continue;
        const yaw = Math.atan2(x - sx, z - sz);
        const gy = this.y(sx, sz);
        if (kind === "sculpture") {
          this.put(P.reindeer, sx, sz, yaw + Math.PI / 2, { dy: -0.2, builder: this.far });
          this.squareSpots.sculpture = [sx, sz];
          // two halves, because obstacleNear takes a box for the circle round it, and one that wide leaves no room for a sign
          for (const half of [-SCULPTURE_BASE.d / 4, SCULPTURE_BASE.d / 4])
            this.q.addBox(sx + Math.cos(yaw) * half, sz - Math.sin(yaw) * half, SCULPTURE_BASE.w / 2, SCULPTURE_BASE.d / 4, yaw + Math.PI / 2);
          this.signQuad("sculpture", 2.4, 0.6, sx + Math.sin(yaw) * 4.6, sz + Math.cos(yaw) * 4.6, gy + 0.9, yaw, false);
          this.q.addBox(sx + Math.sin(yaw) * 4.6, sz + Math.cos(yaw) * 4.6, 1.2, 0.06, yaw, 1.0);
          this.glowB
            .at(sx, sz)
            .add(
              new Proto([{ geo: box(0.3, 0.15, 0.3), color: C("#9fd8ff") }]),
              place(sx + Math.sin(yaw) * 3.6, gy + 0.9, sz + Math.cos(yaw) * 3.6, yaw, 1, 1, 1, this.m),
            );
          this.glow.add(sx, sz, 8, 0.45);
        } else {
          this.glowB.at(sx, sz).add(P.iceBar, place(sx, gy, sz, yaw, 1, 1, 1, this.m));
          this.q.addBox(sx, sz, 3.5, 0.6, yaw, 1.15);
          this.signQuad("icebar", 3.6, 0.9, sx - Math.sin(yaw) * 0.25, sz - Math.cos(yaw) * 0.25, gy + 3.2, yaw);
          this.lights.push({ x: sx + Math.sin(yaw) * 2, y: gy + 2, z: sz + Math.cos(yaw) * 2, color: new THREE.Color("#7fd0ff"), intensity: 50, distance: 14 });
          this.glow.add(sx, sz, 7, 0.4);
          this.fire(sx + Math.sin(yaw) * 2 + Math.cos(yaw) * 4.2, sz + Math.cos(yaw) * 2 - Math.sin(yaw) * 4.2, "candle", 0.3);
          this.fire(sx + Math.sin(yaw) * 2 - Math.cos(yaw) * 4.2, sz + Math.cos(yaw) * 2 + Math.sin(yaw) * 4.2, "candle", 0.7);
        }
        this.occ.add(sx, sz, rad);
        this.avoid.push(sx, sz, rad + 2);
        this.count(kind);
        done = true;
      }
    }
    const bx = x - 9,
      bz = z + 3;
    if (this.free(bx, bz, 2, 0.5)) {
      const yaw = Math.atan2(x - bx, z - bz);
      for (const s of [-1.7, 1.7]) this.put(P.pole(2.6, 0.05, C("#ddd")), bx + Math.cos(yaw) * s, bz - Math.sin(yaw) * s, 0);
      for (const s of [-1.7, 1.7]) thinPoles.push(bx + Math.cos(yaw) * s, bz - Math.sin(yaw) * s, 0.05);
      this.signQuad("welcome", 3.4, 0.85, bx, bz, this.y(bx, bz) + 2.1, yaw);
      this.occ.add(bx, bz, 2);
    }
    const r = rng(3);
    for (let i = 0; i < 4; i++) {
      const a = r() * Math.PI * 2,
        d = 10 + r() * 8;
      const sx = x + Math.cos(a) * d,
        sz = z + Math.sin(a) * d;
      if (this.free(sx, sz, 0.8, 0.5)) {
        this.kBegin(sx, sz);
        this.put(P.snowman[i % 4], sx, sz, Math.atan2(x - sx, z - sz) + (r() - 0.5));
        this.squareSpots.snowmen.push([sx, sz]);
        this.q.addCircle(sx, sz, SNOWMAN.r, SNOWMAN.h, SNOWMAN.ck);
        this.kEnd("snowman", 0.5);
        this.occ.add(sx, sz, 0.9);
        this.count("snowmen");
      }
    }
    return [x, z];
  }

  private placeBusStops(): void {
    if (this.f.busStops?.length) {
      this.placeRealBusStops();
      return;
    }
    const r = rng(11);
    let n = 0;
    this.f.roads.forEach((road) => {
      if (road.kind !== "main" || n >= 6) return;
      walkPolyline(road.points, 240, 60 + r() * 60, (x, z, dx, dz, i) => {
        if (n >= 6 || Math.hypot(x - VILLAGE[0], z - VILLAGE[1]) > 900) return;
        const side = i % 2 ? 1 : -1;
        const nx = -dz * side,
          nz = dx * side;
        const off = road.width / 2 + 3.2;
        const sx = x + nx * off,
          sz = z + nz * off;
        if (!this.free(sx, sz, 2.2, 0.6)) return;
        if (this.q.crossingRoad(sx, sz, dx, dz, -1, 6)) return;
        const yaw = Math.atan2(-nx, -nz);
        this.put(P.busShelter, sx, sz, yaw, { builder: this.far });
        {
          const c = Math.cos(yaw),
            s = Math.sin(yaw);
          const box = (lx: number, lz: number, hw: number, hd: number, h?: number) => this.q.addBox(sx + lx * c + lz * s, sz - lx * s + lz * c, hw, hd, yaw, h);
          box(0, -0.7, 1.64, 0.06, 2.45);
          box(-1.6, -0.05, 0.06, 0.7, 2.45);
          box(1.64, -0.05, 0.06, 0.6, 2.45);
          box(0, -0.42, 1.2, 0.21, 0.5);
          this.q.addTop(sx, sz, 1.8, 0.9, yaw, 2.55, 5);
          for (const lx of [-1.6, 1.6]) addThinPole(sx + lx * c + 0.7 * s, sz - lx * s + 0.7 * c, 0.05, undefined, true);
          addSeat(`bus:${Math.round(sx)}:${Math.round(sz)}`, sx - 0.47 * s, sz - 0.47 * c, this.y(sx, sz), yaw + Math.PI, 0.49, 2.4);
        }
        const px = x + nx * (road.width / 2 + 1.0) + dx * 2.6,
          pz = z + nz * (road.width / 2 + 1.0) + dz * 2.6;
        this.kBegin(px, pz);
        this.put(P.pole(2.9), px, pz, 0);
        this.signQuad("bus", 0.55, 0.55, px, pz, this.y(px, pz) + 2.6, yaw);
        this.kEnd("sign", 0.25);
        this.glowB
          .at(sx, sz)
          .add(new Proto([{ geo: box(0.05, 1.5, 1.1, 1.64, 1.2, -0.05), color: C("#d9e6f0") }]), place(sx, this.y(sx, sz), sz, yaw, 1, 1, 1, this.m));
        this.glow.add(sx, sz, 5, 0.35);
        this.occ.add(sx, sz, 2.6);
        this.occ.add(x + nx * (road.width / 2 + 1), z + nz * (road.width / 2 + 1), 4.0);
        this.avoid.push(sx, sz, 4);
        n++;
        this.count("busStops");
      });
    });
  }

  private placeLiftBases(): void {
    const r = rng(21);
    const boothDone: [number, number][] = [];
    for (const lift of this.f.lifts) {
      if (lift.points.length < 2) continue;
      if (lift.type === "magic_carpet") {
        this.placeSkiSchool(lift);
        continue;
      }
      const fr = liftFrame(lift);
      this.placeQueueStanchions(fr);
      this.occ.add(fr.bx - fr.dx * (fr.q0 + fr.depth / 2), fr.bz - fr.dz * (fr.q0 + fr.depth / 2), fr.depth / 2 + 1.5);
      this.placeLiftTrailMap(fr);
      const served = servedPistes(lift, this.f);
      this.placeLiftPisteSigns(fr, served);
      this.placeLiftSign(fr);
      if (served.length) this.placeTopPisteSigns(lift, served);
      else this.placeDefaultPisteSigns(fr);
      this.placeLiftFlags(fr, r);
      this.placeTicketBooth(fr, r, boothDone);
      if (fr.big) this.placeSlowBanners(lift);
    }
  }

  private placeQueueStanchions(fr: LiftFrame): void {
    const { bx, bz, dx, dz, sx, sz, lanes, laneW, depth, q0 } = fr;
    const ropeCol = fr.lift.type === "gondola" ? C("#c0392b") : C("#1f5fd1");
    for (let k = 0; k <= lanes; k++) {
      const off = (k - lanes / 2) * laneW;
      let prev: THREE.Vector3 | null = null;
      for (let s = 0; s <= depth; s += 2.5) {
        if (k > 0 && k < lanes && ((k % 2 === 0 && s === 0) || (k % 2 === 1 && s >= depth - 0.1))) {
          prev = null;
          continue;
        }
        const px = bx - dx * (q0 + s) + sx * off,
          pz = bz - dz * (q0 + s) + sz * off;
        if (this.q.nearBuilding(px, pz, 0.5) || this.q.isOnRoad(px, pz)) {
          prev = null;
          continue;
        }
        const py = this.y(px, pz);
        this.put(P.stanchion, px, pz, 0);
        addThinPole(px, pz, 0.05, "stanchion");
        const top = new THREE.Vector3(px, py + 0.92, pz);
        if (prev) this.solid.at(px, pz).add(new Proto([{ geo: rod(prev, top, 0.02, 4), color: ropeCol }]), this.m.identity());
        prev = top;
        this.count("queueStanchions");
      }
    }
  }

  private placeLiftTrailMap(fr: LiftFrame): void {
    const { bx, bz, dx, dz, sx, sz, yawDown, halfW, depth, q0 } = fr;
    const mx = bx - dx * (q0 + depth + 3) + sx * (halfW + 4),
      mz = bz - dz * (q0 + depth + 3) + sz * (halfW + 4);
    if (this.free(mx, mz, 2.0, 0.5, true)) {
      this.put(P.trailMap, mx, mz, yawDown, { builder: this.far });
      this.slopeMapBoard(mx + Math.sin(yawDown) * 0.03, mz + Math.cos(yawDown) * 0.03, this.y(mx, mz) + 1.75, yawDown, mx, mz);
      this.q.addBox(mx, mz, 1.75, 0.25, yawDown);
      this.occ.add(mx, mz, 2.2);
      this.count("trailMaps");
    }
  }

  private pisteKey(p: PisteData): string {
    const r = runLabel(this.f, p)!;
    return labelKey.piste(r.ref, r.color);
  }

  private placeLiftPisteSigns(fr: LiftFrame, served: ReturnType<typeof servedPistes>): void {
    const { bx, bz, dx, dz, sx, sz, yawDown, halfW, q0 } = fr;
    served.forEach(({ p }, k) => {
      const px = bx - dx * (q0 + 2 + k * 3) - sx * (halfW + 2.5),
        pz = bz - dz * (q0 + 2 + k * 3) - sz * (halfW + 2.5);
      if (!this.free(px, pz, 0.4, 0.3, true)) return;
      this.kBegin(px, pz);
      this.put(P.pole(2.4), px, pz, 0);
      this.signQuad(this.pisteKey(p), 0.55, 0.55, px, pz, this.y(px, pz) + 2.15, yawDown);
      this.kEnd("sign", 0.25);
      this.occ.add(px, pz, 0.5);
      this.count("pisteSigns");
    });
  }

  private placeLiftSign(fr: LiftFrame): void {
    const { bx, bz, dx, dz, sx, sz, yawDown, halfW, depth, q0 } = fr;
    const lt = liftText(fr.lift);
    if (lt) {
      const px = bx - dx * (q0 + depth + 3) - sx * (halfW + 4),
        pz = bz - dz * (q0 + depth + 3) - sz * (halfW + 4);
      if (this.free(px, pz, 0.5, 0.4, true)) {
        this.kBegin(px, pz);
        this.put(P.pole(2.9), px, pz, 0);
        this.signQuad(labelKey.lift(lt), 1.7, 0.35, px, pz, this.y(px, pz) + 2.6, yawDown);
        this.kEnd("sign", 0.25);
        this.occ.add(px, pz, 0.6);
        this.count("liftSigns");
      }
    }
  }

  private placeDefaultPisteSigns(fr: LiftFrame): void {
    const { bx, bz, dx, dz, sx, sz, yawDown, big, halfW, q0 } = fr;
    for (const [k, col] of (["green", "blue", "red"] as const).entries()) {
      if (!big && k > 0) break;
      const px = bx - dx * (q0 + 2 + k * 3) - sx * (halfW + 2.5),
        pz = bz - dz * (q0 + 2 + k * 3) - sz * (halfW + 2.5);
      if (!this.free(px, pz, 0.4, 0.3, true)) continue;
      this.kBegin(px, pz);
      this.put(P.pole(2.4), px, pz, 0);
      this.signQuad("piste_" + col, 0.55, 0.55, px, pz, this.y(px, pz) + 2.15, yawDown);
      this.kEnd("sign", 0.25);
      this.occ.add(px, pz, 0.5);
      this.count("pisteSigns");
    }
  }

  private placeLiftFlags(fr: LiftFrame, r: () => number): void {
    const { bx, bz, dx, dz, sx, sz, big, halfL, halfW } = fr;
    if (big) {
      const flags = ["flag_fi", "flag_levi", "flag_lapland", "flag_cup", "flag_levi", "flag_fi"];
      for (let i = 0; i < flags.length; i++) {
        const along = -halfL + 2 + i * ((2 * halfL - 4) / (flags.length - 1)) - halfL - 6;
        const px = bx + dx * along + sx * (halfW + 2.2),
          pz = bz + dz * along + sz * (halfW + 2.2);
        if (!this.free(px, pz, 0.3, 0.3, true)) continue;
        const py = this.y(px, pz);
        this.put(P.pole(8, 0.05, C("#e9ecef")), px, pz, 0, { builder: this.far });
        thinPoles.push(px, pz, 0.06);
        const yaw = Math.atan2(sx, sz) + Math.PI / 2 + (r() - 0.5) * 0.4;
        this.flagCloth(flags[i], 1.8, 1.2, px, pz, py + 7.2, yaw);
        this.occ.add(px, pz, 0.4);
        this.count("flags");
      }
    }
  }

  private placeTicketBooth(fr: LiftFrame, r: () => number, boothDone: [number, number][]): void {
    const { bx, bz, dx, dz, sx, sz, yawDown, big, halfW, depth, q0 } = fr;
    if (big && !boothDone.some(([x, z]) => Math.hypot(x - bx, z - bz) < 120)) {
      for (const sgn of [-1, 1]) {
        const px = bx - dx * (q0 + depth + 5) + sx * sgn * (halfW + 9),
          pz = bz - dz * (q0 + depth + 5) + sz * sgn * (halfW + 9);
        if (!this.free(px, pz, 2.2, 1.0, true)) continue;
        const py = this.y(px, pz);
        this.put(P.booth, px, pz, yawDown, { builder: this.far });
        this.glowB.at(px, pz).add(new Proto([{ geo: box(1.6, 0.8, 0.05, 0, 1.55, 1.12), color: C("#ffcf88") }]), place(px, py, pz, yawDown, 1, 1, 1, this.m));
        this.signQuad("tickets", 2.2, 0.55, px + Math.sin(yawDown) * 1.12, pz + Math.cos(yawDown) * 1.12, py + 2.15, yawDown, false);
        this.q.addBox(px, pz, 1.35, 1.15, yawDown, 2.7);
        this.keep.counter(px, pz, yawDown, 1.15, 1.6);
        const fx = Math.sin(yawDown),
          fz = Math.cos(yawDown);
        interactionSpots.add(
          makeSpot({
            kind: "booth",
            ref: fr.lift.id,
            name: fr.lift.name,
            room: "",
            x: px + fx * 1.1,
            z: pz + fz * 1.1,
            y: py,
            nx: fx,
            nz: fz,
            half: BOOTH_HALF_M,
            depth: COUNTER_REACH_M,
            back: COUNTER_LEAN_M,
            aim: ANY_FACING,
          }),
        );
        this.glow.add(px + Math.sin(yawDown) * 2, pz + Math.cos(yawDown) * 2, 5, 0.45);
        this.lights.push({
          x: px + Math.sin(yawDown) * 2,
          y: py + 2,
          z: pz + Math.cos(yawDown) * 2,
          color: new THREE.Color("#ffd29a"),
          intensity: 40,
          distance: 12,
        });
        this.occ.add(px, pz, 2.6);
        this.avoid.push(px, pz, 4);
        boothDone.push([bx, bz]);
        this.count("ticketBooths");
        const rx = px + sx * sgn * 4.5,
          rz = pz + sz * sgn * 4.5;
        if (this.free(rx, rz, 1.7, 0.5, true)) {
          this.kBegin(rx, rz);
          this.put(P.skiRack[Math.floor(r() * P.skiRack.length)], rx, rz, yawDown);
          this.takeRack();
          this.q.addBox(rx, rz, 1.6, 0.35, yawDown, 1.25);
          this.kEnd("rack", 0.4, yawDown, 1.5);
          this.occ.add(rx, rz, 1.8);
          this.count("skiRacks");
        }
        break;
      }
    }
  }

  private placeFellSkiRacks(): void {
    const r = rng(37);
    const putRack = (x: number, z: number, yaw: number, kind: "lift" | "venue"): boolean => {
      if (!this.free(x, z, 1.7, 0.3, true)) return false;
      this.kBegin(x, z);
      this.put(P.skiRack[Math.floor(r() * P.skiRack.length)], x, z, yaw);
      this.takeRack();
      this.q.addBox(x, z, 1.6, 0.35, yaw, 1.25);
      this.kEnd("rack", 0.4, yaw, 1.5);
      this.occ.add(x, z, 1.8);
      this.avoid.push(x, z, 2.5);
      this.count("fellSkiRacks");
      this.count(kind === "lift" ? "fellLiftSkiRacks" : "fellVenueSkiRacks");
      return true;
    };

    for (const lift of this.f.lifts) {
      if (lift.type === "magic_carpet" || lift.points.length < 2) continue;
      const [tx, tz] = lift.points[lift.points.length - 1];
      const [px, pz] = lift.points[lift.points.length - 2];
      const l = Math.hypot(tx - px, tz - pz) || 1;
      const dx = (tx - px) / l,
        dz = (tz - pz) / l;
      const sx = -dz,
        sz = dx;
      const width = lift.type === "gondola" ? 12 : lift.type === "chair_lift" ? 10 : 7;
      let placed = false;
      for (const side of lift.id.length % 2 ? [1, -1] : [-1, 1]) {
        for (const along of [0, -4, 4]) {
          const x = tx + sx * side * width + dx * along,
            z = tz + sz * side * width + dz * along;
          if (putRack(x, z, Math.atan2(-dx, -dz), "lift")) {
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }

    let venueIndex = 0;
    for (const d of this.town.doors) {
      if (!d.venue || Math.hypot(d.x - VILLAGE[0], d.z - VILLAGE[1]) < 900) continue;
      const tx = -d.nz,
        tz = d.nx;
      const yaw = Math.atan2(d.nx, d.nz);
      const preferred = venueIndex++ % 2 ? -1 : 1;
      let placed = false;
      for (const side of [preferred, -preferred]) {
        for (const along of [7.2, 9.5, 11.5]) {
          for (const out of [2.2, 3.2, 4.2, 6.2, 8.2]) {
            const x = d.x + tx * side * along + d.nx * out,
              z = d.z + tz * side * along + d.nz * out;
            if (putRack(x, z, yaw, "venue")) {
              placed = true;
              break;
            }
          }
          if (placed) break;
        }
        if (placed) break;
      }
    }
  }

  private placeTopPisteSigns(lift: LiftData, served: { p: PisteData; end: [number, number] }[]): void {
    for (const { p, end } of served) {
      const pts = Math.hypot(p.points[0][0] - end[0], p.points[0][1] - end[1]) < 1 ? p.points : p.points.slice().reverse();
      let done = false;
      walkPolyline(pts, 1000, 18, (x, z, dx, dz) => {
        if (done) return;
        done = true;
        for (const side of [1, -1]) {
          const px = x - dz * side * 9,
            pz = z + dx * side * 9;
          if (!this.free(px, pz, 0.4, 0.3, true)) continue;
          const yaw = Math.atan2(-dx, -dz);
          this.kBegin(px, pz);
          this.put(P.pole(2.4), px, pz, 0);
          this.signQuad(this.pisteKey(p), 0.6, 0.6, px, pz, this.y(px, pz) + 2.15, yaw);
          this.kEnd("sign", 0.25);
          this.occ.add(px, pz, 0.5);
          this.count("pisteSigns");
          break;
        }
      });
    }
    void lift;
  }

  private placeLeviBlackBanner(): void {
    const g2 = this.f.pistes.filter((p) => p.ref === "G.2" && !p.area && p.points.length >= 2);
    let top: { x: number; z: number; y: number; p: PisteData; first: boolean } | null = null;
    for (const p of g2)
      for (const [i, pt] of [
        [0, p.points[0]],
        [1, p.points[p.points.length - 1]],
      ] as const) {
        const y = this.y(pt[0], pt[1]);
        if (!top || y > top.y) top = { x: pt[0], z: pt[1], y, p, first: i === 0 };
      }
    if (!top) return;
    const pts = top.first ? top.p.points : top.p.points.slice().reverse();
    let done = false;
    walkPolyline(pts, 1000, 25, (x, z, dx, dz) => {
      if (done) return;
      done = true;
      const yaw = Math.atan2(dx, dz);
      const hw = 5.2,
        c = Math.cos(yaw),
        s = Math.sin(yaw);
      const gy = this.y(x, z);
      for (const k of [-hw, hw]) {
        const px = x + c * k,
          pz = z - s * k;
        this.put(P.pole(4.2, 0.07, C("#222")), px, pz, 0);
        thinPoles.push(px, pz, 0.08);
      }
      this.signQuad(labelKey.banner, 2 * hw - 0.2, 1.6, x, z, gy + 3.4, yaw);
      this.occ.add(x, z, hw + 1);
      this.count("startBanners");
    });
  }

  private placeSlowBanners(lift: LiftData): void {
    const [bx, bz] = lift.points[0];
    let n = 0;
    for (const p of this.f.pistes) {
      if (p.type !== "downhill" || p.area || p.points.length < 2 || n >= 2) continue;
      const last = p.points[p.points.length - 1];
      if (Math.hypot(last[0] - bx, last[1] - bz) > 70) continue;
      const pts = p.points.slice().reverse();
      let found = false;
      walkPolyline(pts, 1000, 35, (x, z, dx, dz) => {
        if (found) return;
        found = true;
        const yaw = Math.atan2(dx, dz);
        for (const side of [-1, 1]) {
          const ox = x - dz * side * 12,
            oz = z + dx * side * 12;
          if (!this.free(ox, oz, 1.8, 0.5, true)) continue;
          if ([-1.6, 0, 1.6].some((s) => onTowLine(this.f.lifts, ox + Math.cos(yaw) * s, oz - Math.sin(yaw) * s, SIGN_TOW_CLEAR_M))) {
            this.occ.add(ox, oz, 1.8);
            continue;
          }
          const gy = this.y(ox, oz);
          for (const s of [-1.6, 1.6]) this.put(P.pole(2.2, 0.04, C("#222")), ox + Math.cos(yaw) * s, oz - Math.sin(yaw) * s, 0);
          for (const s of [-1.6, 1.6]) thinPoles.push(ox + Math.cos(yaw) * s, oz - Math.sin(yaw) * s, 0.05);
          this.signQuad("slow", 3.2, 0.8, ox, oz, gy + 1.65, yaw);
          this.occ.add(ox, oz, 1.8);
          this.slowBanners.push(ox, oz);
          this.count("slowBanners");
        }
      });
      n++;
    }
  }

  private placeSkiSchool(lift: LiftData): void {
    const pts = lift.points;
    const [ax, az] = pts[0],
      [bx, bz] = pts[pts.length - 1];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const dx = (bx - ax) / len,
      dz = (bz - az) / len,
      sx = -dz,
      sz = dx;
    const W = 14,
      L0 = -12,
      L1 = len + 6;
    const corners: [number, number][] = [
      [L0, -W],
      [L1, -W],
      [L1, W],
      [L0, W],
    ];
    const P0 = (u: number, v: number): [number, number] => [ax + dx * u + sx * v, az + dz * u + sz * v];
    for (let e = 0; e < 3; e++) {
      const [u0, v0] = corners[e],
        [u1, v1] = corners[e + 1];
      const el = Math.hypot(u1 - u0, v1 - v0);
      for (let s = 1.25; s < el; s += 2.5) {
        const t = s / el;
        const [x, z] = P0(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t);
        if (this.q.nearBuilding(x, z, 0.5) || this.q.isOnRoad(x, z)) continue;
        let onRun = false;
        for (const ps of this.f.pistes) {
          if (onRun || ps.type !== "downhill" || ps.area) continue;
          for (let i = 1; i < ps.points.length && !onRun; i++)
            onRun = distSqToSegment(x, z, ps.points[i - 1][0], ps.points[i - 1][1], ps.points[i][0], ps.points[i][1]) < 14 * 14;
        }
        if (onRun) continue;
        const yaw = Math.atan2((u1 - u0) * dx + (v1 - v0) * sx, (u1 - u0) * dz + (v1 - v0) * sz) + Math.PI / 2;
        this.put(P.schoolFence, x, z, yaw);
        this.q.addBox(x, z, 1.25, 0.06, yaw, 1.1);
        this.count("skiSchoolFence");
      }
    }
    const [hx, hz] = P0(L0 - 2, W - 3);
    if (this.free(hx, hz, 1.8, 0.5, true)) {
      const yaw = Math.atan2(-dx, -dz);
      for (const s of [-1.6, 1.6]) this.put(P.pole(2.2, 0.04, C("#ddd")), hx + Math.cos(yaw) * s, hz - Math.sin(yaw) * s, 0);
      for (const s of [-1.6, 1.6]) thinPoles.push(hx + Math.cos(yaw) * s, hz - Math.sin(yaw) * s, 0.05);
      this.signQuad("skischool", 3.2, 0.8, hx, hz, this.y(hx, hz) + 1.7, yaw);
      this.occ.add(hx, hz, 1.8);
    }
    const [mx, mz] = P0(L0 + 4, -W + 3);
    if (this.free(mx, mz, 0.8, 0.5, true)) {
      this.kBegin(mx, mz);
      this.put(P.snowman[1], mx, mz, Math.atan2(sx, sz));
      this.q.addCircle(mx, mz, SNOWMAN.r, SNOWMAN.h, SNOWMAN.ck);
      this.kEnd("snowman", 0.5);
      this.count("snowmen");
    }
  }

  private placeVenueDressing(): void {
    const r = rng(31);
    for (const d of this.town.doors) {
      const v = d.venue;
      if (!v) continue;
      const tx = -d.nz,
        tz = d.nx;
      const yawOut = Math.atan2(d.nx, d.nz);
      const at = (along: number, out: number): [number, number] => [d.x + tx * along + d.nx * out, d.z + tz * along + d.nz * out];
      const tryPut = (along: number, out: number, rad: number, fn: (x: number, z: number) => void, wallR = 0.45) => {
        for (const a of [along, along * 1.25, along * 0.8])
          for (const o of [out, out * 0.7, out + 0.8]) {
            const [x, z] = at(a, o);
            if (this.free(x, z, rad, 0.3, false, wallR)) {
              fn(x, z);
              return true;
            }
          }
        return false;
      };
      const besidePorch = (x: number, z: number, half: number): number =>
        d.porch ? Math.max(0, PORCH_POST_M + half - Math.abs((x - d.x) * tx + (z - d.z) * tz)) : 0;
      const drinks = v.kind === "bar" || v.kind === "club" || v.kind === "restaurant";
      if (drinks || v.kind === "hotel" || v.kind === "rental") {
        const nr = v.kind === "club" || v.kind === "hotel" || v.kind === "rental" ? 2 : 1;
        for (let k = 0; k < nr; k++) {
          const side = k === 0 ? 1 : -1;
          tryPut(side * 4.2, 0.9, 1.7, (dealtX, dealtZ) => {
            const inWall = (m: number) =>
              [-RACK_HALF_M, RACK_HALF_M].some((e) => this.q.nearBuilding(dealtX + tx * (m + e) + d.nx * 0.3, dealtZ + tz * (m + e) + d.nz * 0.3, 0.1));
            const move = RACK_MOVES_M.find((m) => !inWall(m)) ?? 0;
            const x = dealtX + tx * move,
              z = dealtZ + tz * move;
            this.kBegin(x, z);
            this.put(P.skiRack[Math.floor(r() * P.skiRack.length)], x, z, yawOut);
            this.takeRack();
            this.q.addBox(x, z, 1.6, 0.35, yawOut, 1.25);
            this.kEnd("rack", 0.4, yawOut, 1.5);
            this.occ.add(x, z, 1.8);
            this.avoid.push(x, z, 2.5);
            this.count("skiRacks");
          });
        }
      }
      if (drinks) {
        for (const side of [-1, 1])
          tryPut(side * 2.4, 1.6, 0.5, (x, z) => {
            const move = side * besidePorch(x, z, BASKET_HALF_M);
            this.fire(x + tx * move, z + tz * move, "basket", r(), side > 0);
          });
      } else if (v.kind === "hotel" || v.kind === "cafe" || v.kind === "sauna") {
        for (const side of [-1, 1])
          tryPut(side * 1.6, 1.3, 0.3, (x, z) => {
            const move = side * besidePorch(x, z, TORCH_HALF_M);
            this.fire(x + tx * move, z + tz * move, v.kind === "hotel" ? "torch" : "candle", r());
          });
      }
      if (v.kind === "cafe" || v.kind === "restaurant" || v.kind === "hotel") {
        tryPut(-4.6, 1.2, 1.0, (x, z) => {
          this.kBegin(x, z);
          this.put(P.benchFur, x, z, yawOut);
          this.q.addBox(x, z, 0.9, 0.3, yawOut, 0.85);
          this.kEnd("bench", 0.35, yawOut, 0.85);
          this.occ.add(x, z, 1.0);
          this.count("benches");
        });
      }
      if (v.kind === "shop" || v.kind === "hotel" || v.kind === "cafe") {
        for (let k = 0; k < 3; k++)
          tryPut(-6 - k * 0.6, 1.5, 0.5, (x, z) => {
            this.put(P.kickSled, x, z, yawOut + Math.PI / 2 + (r() - 0.5) * 0.3);
            this.takeable("kicksled", false);
            if (this.lastPut) this.q.addTop(this.lastPut.x, this.lastPut.z, 0.3, 0.95, this.lastPut.yaw, 0.35);
            this.occ.add(x, z, 0.4);
            this.count("kickSleds");
          });
      }
      if (v.kind === "rental") {
        for (let k = 0; k < 4; k++)
          tryPut(7 + k * 1.3, 2.5, 0.8, (x, z) => {
            this.put(P.snowmobile, x, z, yawOut + Math.PI / 2, { paint: C(["#d12a2a", "#f2c200", "#1f5fd1", "#111"][k]) });
            this.takeable("snowmobile", true);
            this.q.addBox(x, z, 0.5, 1.3, yawOut + Math.PI / 2, 1.0);
            this.occ.add(x, z, 1.4);
            this.count("snowmobiles");
          });
      }
      const g = d.y;
      const a = new THREE.Vector3(d.x + tx * -1.6 + d.nx * 0.1, g + 3.3, d.z + tz * -1.6 + d.nz * 0.1);
      const b = new THREE.Vector3(d.x + tx * 1.6 + d.nx * 0.1, g + 3.3, d.z + tz * 1.6 + d.nz * 0.1);
      this.xmasString(a, b, 0.22, r() < 0.5 ? WARM : MULTI, 0.25);
    }
  }

  private placeParking(): void {
    const r = rng(41);
    const hubs: [number, number][] = [];
    const hotels: [number, number][] = [];
    for (const b of this.f.buildings) {
      if (b.kind !== "apartments" && b.kind !== "hotel" && b.kind !== "commercial") continue;
      const cx = b.points.reduce((s, p) => s + p[0], 0) / b.points.length;
      const cz = b.points.reduce((s, p) => s + p[1], 0) / b.points.length;
      hubs.push([cx, cz]);
      if (b.kind === "hotel") hotels.push([cx, cz]);
    }
    const nearHotel = (x: number, z: number) => hotels.some(([hx, hz]) => (hx - x) ** 2 + (hz - z) ** 2 < 70 * 70);
    const nearHub = (x: number, z: number) => hubs.some(([hx, hz]) => (hx - x) ** 2 + (hz - z) ** 2 < 75 * 75);
    const moved: { car: ParkedCar; bay: Bay; id: number; onLane: boolean; market: boolean }[] = [];
    const spare: Bay[] = [];
    const parked: number[] = [];
    const fits = (x: number, z: number, yaw: number): boolean => {
      const ax = [Math.cos(yaw), -Math.sin(yaw), Math.sin(yaw), Math.cos(yaw)];
      for (let i = 0; i < parked.length; i += 3) {
        const dx = parked[i] - x,
          dz = parked[i + 1] - z;
        if (dx * dx + dz * dz > 36) continue;
        const y2 = parked[i + 2];
        const bx = [Math.cos(y2), -Math.sin(y2), Math.sin(y2), Math.cos(y2)];
        let apart = false;
        for (const [px, pz] of [
          [ax[0], ax[1]],
          [ax[2], ax[3]],
          [bx[0], bx[1]],
          [bx[2], bx[3]],
        ]) {
          const ra = 1.02 * Math.abs(ax[0] * px + ax[1] * pz) + 2.55 * Math.abs(ax[2] * px + ax[3] * pz);
          const rb = 1.02 * Math.abs(bx[0] * px + bx[1] * pz) + 2.55 * Math.abs(bx[2] * px + bx[3] * pz);
          if (Math.abs(dx * px + dz * pz) > ra + rb) {
            apart = true;
            break;
          }
        }
        if (!apart) return false;
      }
      return true;
    };
    this.f.roads.forEach((road, ri) => {
      if (road.kind !== "service" || polylineLength(road.points) < 12) return;
      const mid = road.points[Math.floor(road.points.length / 2)];
      if (!nearHub(mid[0], mid[1]) && !nearHub(road.points[0][0], road.points[0][1])) return;
      for (const side of [-1, 1]) {
        let run = 0;
        walkPolyline(road.points, 2.7, 2 + r() * 2, (x, z, dx, dz) => {
          const nx = -dz * side,
            nz = dx * side;
          const off = road.width / 2 + 2.7;
          const cx = x + nx * off,
            cz = z + nz * off;
          let ok = !this.occ.hit(cx, cz, 1.4) && !this.q.pisteAt(cx, cz) && !this.q.onXc(cx, cz, 3);
          for (const [a, b] of [
            [-1.05, -2.3],
            [1.05, -2.3],
            [-1.05, 2.3],
            [1.05, 2.3],
            [0, 0],
          ]) {
            if (!ok) break;
            const px = cx + dx * a + nx * b,
              pz = cz + dz * a + nz * b;
            if (this.q.nearBuilding(px, pz, 0.8)) ok = false;
            const rd = this.q.nearestRoad(px, pz, ri);
            if (rd && rd.edge < 1.2) ok = false;
            if (this.q.crossingRoad(px, pz, dx, dz, ri, 1.0)) ok = false;
          }
          if (!ok) {
            run = 0;
            return;
          }
          run++;
          const onLane = [-1.05, 1.05].some((a) => [-2.3, 0, 2.3].some((b) => this.q.onCarriageway(cx + dx * a + nx * b, cz + dz * a + nz * b)));
          this.parkingBays.push({ x: cx, z: cz, dx, dz, nx, nz });
          const yaw = Math.atan2(nx, nz);
          const occupied = r() < 0.3;
          if (run % 2 === 0) {
            const px = cx + nx * 2.75 + dx * 1.35,
              pz = cz + nz * 2.75 + dz * 1.35;
            if (!this.q.nearBuilding(px, pz, 0.3)) {
              this.dealHeaterPost(px, pz, yaw + Math.PI);
            }
          }
          const bay: Bay = { cx, cz, dx, dz, nx, nz, run };
          if (occupied && fits(cx, cz, yaw)) {
            parked.push(cx, cz, yaw);
            const paint = C(CAR_COLORS[Math.floor(r() * CAR_COLORS.length)]);
            let car: ParkedCar;
            if (r() < 0.13) car = { kind: "mound", pc: paint, yawJitter: (r() - 0.5) * 0.1, cable: false };
            else {
              const kr = r();
              const kind = kr < 0.12 ? "van" : kr < 0.19 ? "pickup" : "car";
              let pc = paint;
              if (kind === "car") {
                const hotel = nearHotel(cx, cz);
                const w = hotel ? STYLE_W_HOTEL : STYLE_W;
                const u = r();
                const style = w.findIndex((q) => u < q);
                const er = r();
                const extra = er < (hotel ? 0.6 : 0.35) ? 0 : er < 0.8 ? 1 : 2;
                const base = hotel && style === 3 ? RENTAL_COLORS[Math.floor(r() * RENTAL_COLORS.length)] : "#" + paint.getHexString();
                pc = C(paintForVariant(base, style + N_CAR_STYLES * extra));
              }
              const yawJitter = (r() - 0.5) * 0.12;
              car = { kind, pc, yawJitter, cable: r() < 0.45 };
            }
            const blocks = onLane || this.carBlocksDoor(car, bay);
            const market = !blocks && inMarket(this.square, cx, cz);
            if (blocks || market) {
              const id = this.takeRecs.length;
              this.takeRecs.length = id + 1;
              moved.push({ car, bay, id, onLane, market });
            } else this.parkCar(car, bay, -1, true);
          } else if (!onLane && !this.keep.hitBox(cx, cz, yaw, SPARE_HW, SPARE_HL) && !inMarket(this.square, cx, cz)) spare.push(bay);
          this.occ.add(cx, cz, 1.5);
        });
      }
    });
    const used = new Set<Bay>();
    for (const m of [...moved.filter((c) => !c.market), ...moved.filter((c) => c.market)]) {
      let best: Bay | null = null,
        bd = Infinity;
      for (const b of spare) {
        if (used.has(b)) continue;
        const d = (b.cx - m.bay.cx) ** 2 + (b.cz - m.bay.cz) ** 2;
        if (d < bd && !this.carBlocksDoor(m.car, b) && fits(b.cx, b.cz, Math.atan2(b.nx, b.nz))) {
          bd = d;
          best = b;
        }
      }
      if (best) {
        used.add(best);
        parked.push(best.cx, best.cz, Math.atan2(best.nx, best.nz));
      }
      this.parkCar(m.car, best ?? m.bay, m.id, !best);
      if (m.market) this.avoid.splice(-3, 3, m.bay.cx, m.bay.cz, 3);
      if (best && (m.onLane || m.market)) {
        const box = this.q.obstacleCount - 1;
        const { x, z } = this.q.obstacleAt(box)!;
        this.q.moveObstacle(box, m.bay.cx, m.bay.cz);
        this.afterDressing.push(() => this.q.moveObstacle(box, x, z));
      }
      this.count(m.market ? "carsMovedFromMarket" : "carsMovedFromDoors");
    }
    for (const b of spare) {
      const yaw = Math.atan2(b.nx, b.nz);
      if (used.has(b) || !fits(b.cx, b.cz, yaw)) continue;
      parked.push(b.cx, b.cz, yaw);
      this.spareBays.push({ x: b.cx, z: b.cz, yaw });
    }
  }

  private carFoot(car: ParkedCar): { back: number; front: number; reach: number; half: number; hw: number } {
    if (car.kind === "mound") return { back: 0, front: 2.35, reach: 2.4, half: 2.3, hw: 1.0 };
    const sh = car.kind === "car" ? vehicleShape("car", carVariant("#" + car.pc.getHexString())) : vehicleShape(car.kind, 1);
    const [hw, f1, f2] = sh.foot!;
    const back = Math.max(0, f2 - 2.35);
    return { back, front: f1 - back, reach: Math.max(f1, f2), half: (f1 + f2) / 2, hw };
  }

  private carBlocksDoor(car: ParkedCar, bay: Bay): boolean {
    const ft = this.carFoot(car);
    return this.keep.hitBox(bay.cx + bay.nx * ft.back, bay.cz + bay.nz * ft.back, Math.atan2(bay.nx, bay.nz), ft.hw + 0.1, ft.reach + 0.15);
  }

  /** The car just parked gets its own length once everything is numbered: what is dealt out later keeps clear of the common length. */
  private fitCar(halfLength: number): void {
    const box = this.q.obstacleCount - 1;
    this.afterDressing.push(() => this.q.growBox(box, 0, halfLength));
  }

  private parkCar(car: ParkedCar, bay: Bay, id: number, cable: boolean): void {
    const { cx, cz, dx, dz, nx, nz, run } = bay;
    const yaw = Math.atan2(nx, nz);
    if (car.kind === "mound") {
      const { proto, foot } = snowedInProto("#" + car.pc.getHexString(), id >= 0 ? id : this.takeRecs.length);
      const yw = yaw + car.yawJitter;
      this.put(proto, cx, cz, yw, { paint: car.pc, dy: PAD_DECK });
      this.takeable("mound", true, -1, id);
      this.count("snowedInCars");
      this.q.addBox(cx - Math.sin(yw) * foot.zc, cz - Math.cos(yw) * foot.zc, foot.hw, foot.hd, yw, foot.top, 5, foot.grid);
      this.avoid.push(cx, cz, 3);
      return;
    }
    const kind = car.kind;
    const ft = this.carFoot(car);
    const px0 = cx + nx * ft.back,
      pz0 = cz + nz * ft.back;
    const detailed = hiDetail() && Math.hypot(cx - this.square[0], cz - this.square[1]) < 125;
    this.put(carProto(kind, car.pc, detailed), px0, pz0, yaw + car.yawJitter, { paint: car.pc, dy: PAD_DECK });
    this.takeable(kind, true, -1, id);
    this.count(kind === "van" ? "vans" : kind === "pickup" ? "pickups" : "cars");
    if (cable && car.cable) {
      const gy = this.y(cx, cz);
      const a = new THREE.Vector3(cx + nx * (ft.front - 0.05), gy + 0.62, cz + nz * (ft.front - 0.05));
      const b = new THREE.Vector3(cx + nx * 2.75 + dx * 1.35 * (run % 2 ? 1 : -1), gy + 1.0, cz + nz * 2.75 + dz * 1.35 * (run % 2 ? 1 : -1));
      const m = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      m.y -= 0.35;
      this.solid.at(cx, cz).add(
        new Proto([
          { geo: rod(a, m, 0.012, 3), color: C("#e07a10") },
          { geo: rod(m, b, 0.012, 3), color: C("#e07a10") },
        ]),
        this.m.identity(),
      );
    }
    const parkH = kind === "van" ? 2.0 : kind === "pickup" ? 1.85 : 1.45;
    const parkCk = kind === "van" ? 2 : kind === "pickup" ? 3 : 1;
    this.q.addBox(px0, pz0, 0.95, 2.3, yaw, parkH, parkCk);
    this.fitCar(ft.half);
    this.avoid.push(cx, cz, 3);
  }

  private placeSnowbanks(): void {
    const r = rng(51);
    const crossKinds = new Set(["main", "street", "service", "path"]);
    const CARRIAGEWAYS = new Set(["main", "street", "service"]);
    const PROF: [number, number, number, number][] = [
      [0.0, 0.0, -0.85, 0.53],
      [0.24, 0.46, -0.72, 0.69],
      [0.58, 0.82, -0.38, 0.92],
      [1.0, 1.0, 0, 1],
      [1.4, 0.81, 0.34, 0.94],
      [1.74, 0.43, 0.68, 0.73],
      [2.08, 0.0, 0.85, 0.53],
    ];
    const COLS = [C("#a9a7a2"), C("#c5c9cf"), C("#dce2ea"), C("#f1f4f8"), C("#e9eef5"), C("#dce5ef"), C("#d2dce7")];
    const total = { m: 0 };
    this.f.roads.forEach((road, ri) => {
      const kind = road.kind;
      if (kind !== "main" && kind !== "street" && kind !== "service") return;
      const mid = road.points[Math.floor(road.points.length / 2)];
      const dCentre = Math.hypot(mid[0] - VILLAGE[0], mid[1] - VILLAGE[1]);
      if (kind === "service" && dCentre > 1300) return;
      const H = kind === "main" ? 1.05 : kind === "street" ? 0.82 : 0.56;
      const Wd = kind === "main" ? 1.1 : kind === "street" ? 0.95 : 0.7;
      const step = 2.5;
      for (const side of [-1, 1]) {
        const phase = r() * 100;
        let run: { x: number; z: number; nx: number; nz: number; h: number }[] = [];
        const flush = () => {
          if (run.length >= 3) this.bankStrip(run, PROF, COLS, Wd, road.width / 2 + 0.15);
          total.m += run.length * step;
          run = [];
        };
        walkPolyline(road.points, step, step / 2, (x, z, dx, dz) => {
          const nx = -dz * side,
            nz = dx * side;
          const e = road.width / 2 + 0.15 + 0.9 * Wd;
          const px = x + nx * e,
            pz = z + nz * e;
          const ix = x + nx * (road.width / 2 + 0.15),
            iz = z + nz * (road.width / 2 + 0.15),
            ox = x + nx * (road.width / 2 + 0.15 + 2.08 * Wd),
            oz = z + nz * (road.width / 2 + 0.15 + 2.08 * Wd);
          const steep = Math.abs(this.y(ox, oz) - this.y(ix, iz)) > 2.08 * Wd * 0.58;
          const blocked =
            steep ||
            this.q.crossingRoad(px, pz, dx, dz, ri, kind === "service" ? 1.2 : 2.2, crossKinds) ||
            (this.q.nearestRoad(px, pz, ri, CARRIAGEWAYS)?.edge ?? Infinity) < 0.8 * Wd ||
            this.q.nearBuilding(px, pz, 1.2) ||
            this.occ.hit(px, pz, 0.9) ||
            this.q.pisteAt(px, pz) !== null ||
            this.q.onXc(px, pz, 1) ||
            this.q.obstacleNear(px, pz, 0.8);
          if (blocked) {
            flush();
            return;
          }
          const s = run.length + phase;
          const h = H * (0.75 + 0.18 * Math.sin(s * 0.37) + 0.12 * Math.sin(s * 1.13 + 2.0) + 0.06 * (r() - 0.5));
          run.push({ x, z, nx, nz, h });
        });
        flush();
      }
    });
    this.count("snowbankMetres", Math.round(total.m));
  }

  private bankStrip(
    run: { x: number; z: number; nx: number; nz: number; h: number }[],
    PROF: [number, number, number, number][],
    COLS: THREE.Color[],
    wScale: number,
    edge: number,
  ): void {
    const b: MeshBuilder = this.banks.at(run[Math.floor(run.length / 2)].x, run[Math.floor(run.length / 2)].z);
    const base = b.count;
    const np = PROF.length;
    const n = run.length;
    for (let i = 0; i < n; i++) {
      const s = run[i];
      const taper = Math.min(1, (i + 0.3) / 2, (n - 1 - i + 0.3) / 2);
      for (let k = 0; k < np; k++) {
        const [d, hk, no, nu] = PROF[k];
        const rough = k > 0 && k < np - 1 ? Math.sin(i * 1.91 + k * 1.7) * 0.5 + Math.sin(i * 0.59 + k * 3.3) * 0.5 : 0;
        const off = edge + d * wScale + rough * 0.18;
        const x = s.x + s.nx * off,
          z = s.z + s.nz * off;
        b.pos.push(x, this.y(x, z) - 0.05 + hk * s.h * taper * (1 + rough * 0.18), z);
        const l = Math.hypot(no, nu);
        b.nor.push((s.nx * no) / l, nu / l, (s.nz * no) / l);
        const c = COLS[k];
        const shade = 0.96 + rough * 0.045 + Math.sin(i * 0.31 + k * 2.4) * 0.02;
        b.col.push(c.r * shade, c.g * shade, c.b * shade);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let k = 0; k < np - 1; k++) {
        const a = base + i * np + k,
          c = a + np;
        const ax = run[i].x,
          az = run[i].z,
          bx = run[i + 1].x,
          bz = run[i + 1].z;
        const along = (bx - ax) * run[i].nz - (bz - az) * run[i].nx;
        if (along > 0) b.idx.push(a, a + 1, c, a + 1, c + 1, c);
        else b.idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
  }

  private placeStreetFurniture(): void {
    const r = rng(61);
    this.f.roads.forEach((road, ri) => {
      if (road.kind !== "main" && road.kind !== "street" && road.kind !== "path") return;
      walkPolyline(road.points, road.kind === "path" ? 70 : 55, 10 + r() * 30, (x, z, dx, dz, i) => {
        const dc = Math.hypot(x - VILLAGE[0], z - VILLAGE[1]);
        if (dc > (road.kind === "path" ? 650 : 800)) return;
        const side = (i + ri) % 2 ? 1 : -1;
        const nx = -dz * side,
          nz = dx * side;
        const off = road.width / 2 + (road.kind === "path" ? 1.0 : 2.9);
        const px = x + nx * off,
          pz = z + nz * off;
        const yaw = Math.atan2(-nx, -nz);
        const what = r();
        if (what < 0.45) {
          if (!this.free(px, pz, 1.0, 0.4)) return;
          const fur = r() < 0.45 && dc < 450;
          this.kBegin(px, pz);
          this.put(fur ? P.benchFur : P.benchSnow, px, pz, yaw);
          this.q.addBox(px, pz, 0.9, 0.3, yaw, 0.85);
          this.kEnd("bench", 0.35, yaw, 0.85);
          this.occ.add(px, pz, 1.0);
          this.count("benches");
          const bx = px + dx * 1.4,
            bz = pz + dz * 1.4;
          if (r() < 0.6 && this.free(bx, bz, 0.35, 0.3)) {
            this.kBegin(bx, bz);
            this.put(P.bin, bx, bz, yaw);
            this.q.addCircle(bx, bz, 0.3, 1.05);
            this.kEnd("bin", 0.3);
            this.occ.add(bx, bz, 0.4);
            this.count("bins");
          }
        } else if (what < 0.62) {
          if (!this.free(px, pz, 0.4, 0.3)) return;
          this.kBegin(px, pz);
          this.put(P.bin, px, pz, yaw);
          this.q.addCircle(px, pz, 0.3, 1.05);
          this.kEnd("bin", 0.3);
          this.occ.add(px, pz, 0.4);
          this.count("bins");
        } else if (what >= 0.72 && what < 0.86 && dc < 550) {
          const tx = x + nx * (off + 1.5),
            tz = z + nz * (off + 1.5);
          if (!this.free(tx, tz, 1.4, 0.8)) return;
          this.decoratedSpruce(tx, tz, 3.5 + r() * 3, r());
        }
      });
    });
    let dirN = 0;
    this.f.roads.forEach((road, ri) => {
      if (road.kind !== "street" && road.kind !== "main") return;
      const [x0, z0] = road.points[0];
      if (Math.hypot(x0 - VILLAGE[0], z0 - VILLAGE[1]) > 1100) return;
      const [x1, z1] = road.points[1];
      const l = Math.hypot(x1 - x0, z1 - z0) || 1;
      const dx = (x1 - x0) / l,
        dz = (z1 - z0) / l;
      const off = road.width / 2 + 1.3;
      const px = x0 + dx * 6 - dz * off,
        pz = z0 + dz * 6 + dx * off;
      if (road.kind === "street" && this.f.busStops && !road.name) return;
      if (!this.free(px, pz, 0.4, 0.4)) return;
      const yaw = Math.atan2(dz, -dx) + Math.PI / 2;
      const gy = this.y(px, pz);
      this.kBegin(px, pz);
      this.put(P.pole(3.0, 0.045), px, pz, 0);
      if (road.kind === "street") {
        if (this.f.busStops) {
          if (road.name) this.signQuad(labelKey.street(road.name), 1.5, 0.31, px, pz, gy + 2.75, yaw);
        } else this.signQuad("street" + (ri % STREET_NAMES.length), 1.5, 0.31, px, pz, gy + 2.75, yaw);
        this.count("streetSigns");
      } else if (this.f.busStops) {
        void dirN;
        dirBoards(x0, z0, ri).forEach((bd, j) => this.fingerBoard(bd.label, bd.brown, px, pz, gy + 2.75 - j * 0.45, bd.tx, bd.tz));
        this.count("directionSigns");
      } else {
        const k = dirN++ % 6;
        this.signQuad("dir" + k, 1.7, 0.35, px, pz, gy + 2.75, yaw + 0.25);
        this.signQuad("dir" + ((k + 3) % 6), 1.7, 0.35, px, pz, gy + 2.3, yaw - 0.35);
        this.count("directionSigns");
      }
      this.kEnd("sign", 0.25);
      this.occ.add(px, pz, 0.5);
    });
  }

  private placeYards(): void {
    const r = rng(71);
    const molokDone: [number, number][] = [];
    for (const d of this.town.doors) {
      if (d.venue) continue;
      const tx = -d.nz,
        tz = d.nx;
      const yawOut = Math.atan2(d.nx, d.nz);
      const dc = Math.hypot(d.x - VILLAGE[0], d.z - VILLAGE[1]);
      const at = (along: number, out: number): [number, number] => [d.x + tx * along + d.nx * out, d.z + tz * along + d.nz * out];
      if (d.kind === "cabin" || d.kind === "house") {
        const roll = r();
        if (roll < 0.3) {
          const [x, z] = at(2.0 + r(), 1.4);
          if (this.free(x, z, 0.5, 0.3)) {
            this.put(P.kickSled, x, z, yawOut + Math.PI / 2 + (r() - 0.5) * 0.4);
            this.takeable("kicksled", false);
            if (this.lastPut) this.q.addTop(this.lastPut.x, this.lastPut.z, 0.3, 0.95, this.lastPut.yaw, 0.35);
            this.occ.add(x, z, 0.6);
            this.count("kickSleds");
          }
        } else if (roll < 0.48 && dc > 250) {
          const [x, z] = at(-(4 + r() * 2), 3.5);
          if (this.free(x, z, 1.3, 0.5)) {
            const sy = yawOut + (r() < 0.5 ? 0.4 : -2.6);
            this.put(P.snowmobile, x, z, sy, { paint: C(["#d12a2a", "#f2c200", "#1f5fd1", "#111", "#e8e8e8", "#2a8a3a"][Math.floor(r() * 6)]) });
            this.takeable("snowmobile", true);
            this.q.addBox(x, z, 0.5, 1.3, sy, 1.0);
            this.occ.add(x, z, 1.4);
            this.avoid.push(x, z, 2);
            this.count("snowmobiles");
          }
        } else if (roll < 0.58) {
          const [x, z] = at(3 + r() * 3, 5 + r() * 3);
          if (this.free(x, z, 0.8, 0.8)) {
            this.kBegin(x, z);
            this.put(P.snowman[Math.floor(r() * 4)], x, z, yawOut + (r() - 0.5));
            this.q.addCircle(x, z, SNOWMAN.r, SNOWMAN.h, SNOWMAN.ck);
            this.kEnd("snowman", 0.5);
            this.occ.add(x, z, 0.9);
            this.avoid.push(x, z, 1.5);
            this.count("snowmen");
          }
        } else if (roll < 0.66) {
          const [x, z] = at(1.8, 2.2);
          if (this.free(x, z, 0.6, 0.3)) {
            this.kBegin(x, z);
            this.put(P.sledge, x, z, yawOut + r() * 3, { paint: C(["#d12a2a", "#1f5fd1", "#2bb673", "#ff8a00"][Math.floor(r() * 4)]) });
            this.kEnd("sledge", 0.5);
            this.occ.add(x, z, 0.6);
            this.count("sledges");
          }
        }
        if (r() < 0.25) {
          const [x, z] = at(-1.4, 1.2);
          const seed = r();
          if (!this.q.onCarriageway(x, z) && !this.q.nearBuilding(x, z, 0.3)) this.fire(x, z, "candle", seed);
          else this.occ.add(x, z, 0.4);
        }
        if (r() < 0.22) {
          const fo = 7 + r() * 3;
          for (let s = -9; s <= 9; s += 2.1) {
            if (Math.abs(s) < 2) continue;
            const [x, z] = at(s, fo);
            if (!this.free(x, z, 1.0, 0.6)) continue;
            const inVehicle = [-1, -0.5, 0, 0.5, 1].some((k) => this.inVehicle(x + tx * k * FENCE_HALF_M, z + tz * k * FENCE_HALF_M, 0.1));
            this.leaveOut = inVehicle;
            this.kBegin(x, z);
            this.put(P.fence, x, z, yawOut + Math.PI);
            if (!inVehicle) {
              this.q.addBox(x, z, 1.05, 0.1, yawOut + Math.PI, 1.1);
              for (const k of [-1, 0, 1]) this.fences.push(x + tx * k, z + tz * k);
            }
            this.kEnd("fence", 0.3, yawOut + Math.PI, 1.0);
            this.leaveOut = false;
            this.occ.add(x, z, 0.9);
            this.count("fenceSegments");
          }
        }
      } else if ((d.kind === "apartments" || d.kind === "hotel") && !molokDone.some(([x, z]) => Math.hypot(x - d.x, z - d.z) < 60)) {
        for (const along of [6, -6]) {
          const [x, z] = at(along, 4.5);
          if (!this.free(x, z, 2.6, 0.6)) continue;
          for (let k = -1; k <= 1; k++) {
            const mx = x + tx * k * 1.8,
              mz = z + tz * k * 1.8;
            this.put(P.molok, mx, mz, 0);
            this.q.addCircle(mx, mz, 0.8, 1.3);
          }
          this.occ.add(x, z, 2.8);
          this.avoid.push(x, z, 3);
          molokDone.push([d.x, d.z]);
          this.count("moloks", 3);
          break;
        }
        for (let k = 0; k < 2; k++) {
          const [x, z] = at(2.2 + k * 0.6, 1.4);
          if (r() < 0.5 && this.free(x, z, 0.4, 0.3)) {
            this.put(P.kickSled, x, z, yawOut + Math.PI / 2 + (r() - 0.5) * 0.3);
            this.takeable("kicksled", false);
            if (this.lastPut) this.q.addTop(this.lastPut.x, this.lastPut.z, 0.3, 0.95, this.lastPut.yaw, 0.35);
            this.occ.add(x, z, 0.4);
            this.count("kickSleds");
          }
        }
      }
    }
    for (let i = 0; i < 60; i++) {
      const a = r() * Math.PI * 2,
        dd = 60 + r() * 600;
      const x = VILLAGE[0] + Math.cos(a) * dd,
        z = VILLAGE[1] + Math.sin(a) * dd;
      if (!this.free(x, z, 0.9, 2.5)) continue;
      this.kBegin(x, z);
      this.put(P.snowman[Math.floor(r() * 4)], x, z, r() * 6.28);
      this.q.addCircle(x, z, SNOWMAN.r, SNOWMAN.h, SNOWMAN.ck);
      this.kEnd("snowman", 0.5);
      this.occ.add(x, z, 0.9);
      this.avoid.push(x, z, 1.5);
      this.count("snowmen");
    }
  }

  /** A lance reaches the height of any passing chair or cabin, a fan only that of the low ones near a station. */
  private cannonUnderLift(x: number, z: number, yaw: number, lance: boolean): boolean {
    const lifts = this.f.lifts;
    const under =
      underLift(lifts, x, z, CANNON_LIFT_CLEAR_M) || underLift(lifts, x + Math.sin(yaw) * LANCE_TIP_M, z + Math.cos(yaw) * LANCE_TIP_M, CANNON_LIFT_CLEAR_M);
    return under && (lance || nearLiftEnd(lifts, x, z, LOW_CABINS_M));
  }

  private placeSnowCannons(): void {
    const r = rng(81);
    const course = this.f.pistes.find((p) => p.id === featureAnchor("event.piste.start"))?.points ?? [];
    const onCourse = (x: number, z: number) => course.length > 1 && distToPolyline(course, x, z) < CANNON_COURSE_CLEAR_M;
    const isFree = (x: number, z: number) => !this.occ.hit(x, z, 2) && !this.q.nearBuilding(x, z, 2) && !this.q.isOnRoad(x, z);
    this.f.pistes.forEach((p: PisteData, pi) => {
      if (p.type !== "downhill" || p.area || p.points.length < 2) return;
      if (p.difficulty !== "easy" && p.difficulty !== "intermediate" && p.difficulty !== "novice") return;
      if (polylineLength(p.points) < 250 || (pi * 7919) % 10 > 5) return;
      walkPolyline(p.points, 75, 20 + r() * 30, (x, z, dx, dz, i) => {
        const side = i % 2 ? 1 : -1;
        const off = 16 + r() * 3;
        const outX = -dz * side,
          outZ = dx * side;
        let cx = x + outX * off,
          cz = z + outZ * off;
        if (!isFree(cx, cz)) return;
        const yaw = Math.atan2(dz * side, -dx * side) + (r() - 0.5) * 0.5;
        const lance = r() < 0.3;
        if (onTowLine(this.f.lifts, cx, cz, 4)) {
          r();
          return;
        }
        if (this.cannonUnderLift(cx, cz, yaw, lance)) {
          const aside = CANNON_ASIDE_M.find((m) => {
            const ax = cx + outX * m,
              az = cz + outZ * m;
            return !this.cannonUnderLift(ax, az, yaw, lance) && isFree(ax, az);
          });
          if (aside === undefined) {
            this.occ.add(cx, cz, 2);
            this.avoid.push(cx, cz, 4);
            r();
            return;
          }
          cx += outX * aside;
          cz += outZ * aside;
        }
        if (onCourse(cx, cz)) {
          this.occ.add(cx, cz, 2);
          this.avoid.push(cx, cz, 4);
          const { dx: alongX, dz: alongZ } = nearestDir(course, cx, cz);
          const aside = CANNON_OFF_COURSE_M.find((m) => {
            const ax = cx - alongZ * m,
              az = cz + alongX * m;
            return !onCourse(ax, az) && isFree(ax, az) && !onTowLine(this.f.lifts, ax, az, 4) && !this.cannonUnderLift(ax, az, yaw, lance);
          });
          if (aside !== undefined) {
            cx -= alongZ * aside;
            cz += alongX * aside;
          }
        }
        this.put(lance ? P.lance : P.cannon, cx, cz, yaw, { builder: this.far });
        if (!lance) {
          const sx = cx + Math.sin(yaw) * 2.2,
            sz = cz + Math.cos(yaw) * 2.2;
          const n = this.hf.normalAt(sx, sz, new THREE.Vector3());
          this.far.at(sx, sz).add(P.snowPile, placeTilted(sx, this.y(sx, sz) - 0.06, sz, yaw, n, 1, this.m));
        }
        this.q.addCircle(cx, cz, lance ? 0.6 : 1.0, lance ? LANCE_TOP_M : CANNON_TOP_M, CK.wall);
        this.q.lastIsLow();
        this.occ.add(cx, cz, 2);
        this.cannons.push(cx, cz, yaw);
        this.avoid.push(cx, cz, 4);
        this.count(lance ? "snowLances" : "snowCannons");
        const sprays = r() < 0.35;
        if (!lance) this.fanCannons.push({ x: cx, z: cz, yaw, sprays });
        if (sprays) {
          const gy = this.y(cx, cz);
          const fx = Math.sin(yaw),
            fz = Math.cos(yaw);
          if (lance) this.sprays.push(cx + fx * 2.4, gy + 6.5, cz + fz * 2.4, fx, fz);
          else pushFanSpray(this.sprays, cx, gy, cz, yaw);
        }
      });
    });
    this.count("activeCannons", this.sprays.length / 5);
  }

  private placeEaveLights(): void {
    const r = rng(91);
    for (const e of this.town.eaves) {
      const pal = r() < 0.7 ? WARM : MULTI;
      this.xmasString(new THREE.Vector3(e[0], e[1], e[2]), new THREE.Vector3(e[3], e[4], e[5]), 0.4, pal, 0.1);
    }
    this.count("christmasBulbs", this.xmasPos.length / 3);
  }

  private build(glowU: GlowUniforms): void {
    const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyGlow(solidMat, glowU, this.hf.half, { scale: 1.1 });
    artMaterial("scenery", solidMat);
    this.solidMat = solidMat;
    const bankMat = this.makeBankMaterial(glowU);
    this.bankMat = bankMat;
    const signMat = new THREE.MeshLambertMaterial({
      map: this.atlas.texture,
      emissiveMap: this.atlas.texture,
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 0.25,
    });
    applyGlow(signMat, glowU, this.hf.half, { scale: 0.8 });
    artMaterial("signs", signMat);
    this.signMat = signMat;
    this.sm.texture.anisotropy = 8;
    this.mapMat = new THREE.MeshLambertMaterial({
      map: this.sm.texture,
      emissiveMap: this.sm.texture,
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 0.25,
    });
    applyGlow(this.mapMat, glowU, this.hf.half, { scale: 0.8 });
    this.pinMat = new THREE.MeshLambertMaterial({
      map: this.sm.texture,
      emissiveMap: this.sm.texture,
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 0.25,
      alphaTest: 0.5,
    });
    applyGlow(this.pinMat, glowU, this.hf.half, { scale: 0.8 });
    const flagMat = new THREE.MeshLambertMaterial({
      map: this.atlas.texture,
      emissiveMap: this.atlas.texture,
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 0.25,
    });
    applyGlow(flagMat, glowU, this.hf.half, { scale: 0.8 });
    applyFlagCloth(flagMat, "world", { L: 1.8 });
    this.flagMat = flagMat;
    {
      const simMat = new THREE.MeshLambertMaterial({
        map: this.atlas.texture,
        emissiveMap: this.atlas.texture,
        emissive: new THREE.Color(1, 1, 1),
        emissiveIntensity: 0.25,
      });
      applyGlow(simMat, glowU, this.hf.half, { scale: 0.8 });
      setFlagSimMaterial("station", simMat, flagMat);
    }
    const flagDepth = flagDepthMaterial("world", { L: 1.8 });
    const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.glowMat = glowMat;

    const chunks = new Map<string, PropChunk>();
    const add = (set: Chunked, mat: THREE.Material, name: string, order = 0, range = FAR_RANGE, far?: readonly FarTier[]) => {
      for (const [k, b] of set.map) {
        if (b.empty) continue;
        const mesh = deferredMeshes.mesh(set, k, mat, range, far);
        this.meshOf.set(b, mesh);
        mesh.name = name;
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = order;
        this.group.add(mesh);
        const key = `${set.size}:${k * 4 + (range === NEAR_RANGE ? 1 : range === BANK_RANGE ? 2 : range === YARD_SHOW_LOW ? 3 : 0)}`;
        let c = chunks.get(key);
        if (!c) {
          const [cx, cz] = set.centre(k);
          chunks.set(key, (c = { meshes: [], cx, cz, range }));
        }
        c.meshes.push(mesh);
      }
    };
    add(this.solid, solidMat, "props-near", 0, NEAR_RANGE, FAR_PROPS);
    add(this.far, solidMat, "props-far");
    add(this.banks, bankMat, "snowbanks", 0, BANK_RANGE);
    if (this.yardB) add(this.yardB, solidMat, "props-yard", 0, YARD_SHOW_LOW);
    if (this.yardSignB) add(this.yardSignB, signMat, "prop-signs", 0, YARD_SHOW_LOW);
    add(this.candleB, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), "prop-candles", 0, this.yardB ? YARD_SHOW_LOW : FAR_RANGE);
    add(this.signB, signMat, "prop-signs", 0, NEAR_RANGE);
    add(this.mapB, this.mapMat, "slope-maps", 0, NEAR_RANGE);
    add(this.pinB, this.pinMat, "slope-map-pins", 0, NEAR_RANGE);
    add(this.flagB, flagMat, "prop-flags");
    for (const o of this.group.children) if (o.name === "prop-flags") hookFlagMesh(o as THREE.Mesh, flagDepth);
    add(this.glowB, glowMat, "prop-lights");
    add(this.flameB, flameMaterial(), "flames", 5);
    this.chunks = [...chunks.values()];

    this.addChristmasBulbs();
  }

  private makeBankMaterial(glowU: GlowUniforms): THREE.MeshLambertMaterial {
    const bankMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyGlow(bankMat, glowU, this.hf.half, { scale: 1.1 });
    const bankGlowCompile = bankMat.onBeforeCompile;
    bankMat.onBeforeCompile = (shader, renderer) => {
      bankGlowCompile.call(bankMat, shader, renderer);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
float bankHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float bankNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bankHash(i), bankHash(i + vec2(1.0, 0.0)), f.x),
    mix(bankHash(i + vec2(0.0, 1.0)), bankHash(i + vec2(1.0)), f.x), f.y);
}`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
{
  float close = 1.0 - smoothstep(18.0, 95.0, length(vGWPos.xz - cameraPosition.xz));
  if (close > 0.0) {
    float broad = bankNoise(vGWPos.xz * 0.42);
    float grain = bankNoise(vGWPos.xz * 7.0);
    float ripple = sin(dot(vGWPos.xz, normalize(vec2(0.8, 0.6))) * 11.0 + broad * 4.0);
    diffuseColor.rgb *= mix(1.0, 0.95 + broad * 0.055 + grain * 0.035 + ripple * 0.012, close);
  }
}`,
        );
    };
    bankMat.customProgramCacheKey = () => "snowbanks-glow-2";
    artMaterial("snowPiles", bankMat);
    return bankMat;
  }

  private addChristmasBulbs(): void {
    if (!(this.xmasPos.length || this.yardBulbs?.size)) return;
    const m = new THREE.PointsMaterial({
      size: 0.42,
      map: haloTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <fog_vertex>", "gl_PointSize = max(gl_PointSize, 1.6);\n#include <fog_vertex>");
    };
    this.xmasMat = m;
    const bulbs = new THREE.Group();
    bulbs.name = "christmas-lights";
    this.group.add(bulbs);
    const points = (pos: number[], col: number[]): THREE.Points => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      g.computeBoundingSphere();
      const o = new THREE.Points(g, m);
      o.name = "christmas-bulbs";
      o.renderOrder = 11;
      bulbs.add(o);
      return o;
    };
    if (this.xmasPos.length) points(this.xmasPos, this.xmasCol);
    if (this.yardBulbs && this.yardB)
      for (const [k, l] of this.yardBulbs) {
        const [cx, cz] = this.yardB.centre(k);
        this.chunks.push({ meshes: [points(l.pos, l.col)], cx, cz, range: YARD_SHOW_LOW });
      }
  }

  setNight(n: number, on: number): void {
    this.signMat.emissiveIntensity = (0.18 + 0.35 * n) * on;
    this.flagMat.emissiveIntensity = this.signMat.emissiveIntensity;
    this.mapMat.emissiveIntensity = this.pinMat.emissiveIntensity = 0.22 + 0.45 * n;
    this.solidMat.color.setScalar(1 + 0.25 * n);
    this.bankMat.color.copy(this.solidMat.color);
    this.glowMat.color.setScalar(DEAD_LIGHT + (1 - DEAD_LIGHT) * on);
    if (this.xmasMat) this.xmasMat.opacity = (0.55 + 0.45 * n) * on;
  }

  tick(dt: number): void {
    tickFlames(dt);
  }

  update(camera: THREE.Camera): void {
    const p = camera.position;
    for (const c of this.chunks) {
      const vis = dist2(c.cx - p.x, c.cz - p.z) < c.range;
      for (const m of c.meshes) deferredMeshes.show(m, vis);
    }
  }
}

const WARM = [C("#ffd890"), C("#ffe2a8"), C("#ffc870")].map((c) => c.multiplyScalar(1.6));
const MULTI = [C("#ff3030"), C("#30ff60"), C("#3a7bff"), C("#ffd030"), C("#ff60d0")].map((c) => c.multiplyScalar(1.5));

/** The radius of a village spruce at chest height, for each metre it is tall. */
const SPRUCE_SKIRT = 0.1;

const P = {
  benchFur: benchProto(true),
  benchSnow: benchProto(false),
  bin: binProto(),
  heaterPost: heaterPostProto(),
  molok: molokProto(),
  busShelter: busShelterProto(),
  bikeRack: bikeRackProto(),
  skiRack: [1, 2, 3, 4, 5].map((seed) => standsSolid(skiRackProto(seed))),
  basket: (() => {
    let p: Proto | null = null;
    return () => (p ??= fireBasketProto());
  })(),
  candle: (() => {
    let p: Proto | null = null;
    return () => (p ??= standsSolid(logCandleProto()));
  })(),
  torch: (() => {
    let p: Proto | null = null;
    return () => (p ??= standsSolid(torchProto()));
  })(),
  kickSled: kickSledProto(),
  snowmobile: snowmobileProto(),
  sledge: sledgeProto(),
  snowman: [snowmanProto(0), snowmanProto(1), snowmanProto(2), snowmanProto(3)],
  fence: fenceProto(),
  trailMap: trailMapProto(),
  booth: boothProto(),
  stanchion: stanchionProto(),
  schoolFence: schoolFenceProto(),
  cannon: cannonProto(),
  snowPile: standsSolid(snowPileProto()),
  lance: lanceProto(),
  spruce: (() => {
    const cache = new Map<number, Proto>();
    return (seed: number, detailed: boolean) => {
      const k = detailed ? seed + 10 : seed;
      let p = cache.get(k);
      if (!p) {
        const art = artModel("villageSpruce")?.(seed);
        p = art ? new Proto([{ geo: art, color: C("#ffffff"), vertexColors: true }]) : detailed ? winterSpruce(100 + seed) : spruceProto(5, 100 + seed);
        cache.set(k, p);
      }
      return p;
    };
  })(),
  pole: (() => {
    const cache = new Map<string, Proto>();
    return (h: number, r = 0.04, color = C("#8a9098")) => {
      const key = `${h}-${r}-${color.getHexString()}`;
      let p = cache.get(key);
      if (!p) cache.set(key, (p = poleProto(h, r, color)));
      return p;
    };
  })(),
  reindeer: reindeerSculptureProto(),
  iceBar: iceBarProto(),
};
export type { DoorInfo, RoadData };
