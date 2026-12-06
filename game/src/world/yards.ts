// Yard and courtyard dressing around village buildings: woodpiles, sheds, outhouses, kotas, fire pits with
// reindeer-hide benches, snowmobiles under tarps, shovels in snow piles, mailboxes, bikes buried in snow,
// carpet-beating racks, waste shelters, swings, picnic tables under snow, clotheslines with frozen laundry,
// flag poles with pennants, grills, toboggans, ice / snow lanterns and bushes / small spruces with lights.
// Placed deterministically around building outlines (off roads, pistes and door paths) and merged per
// 150 m chunk and per material like props.ts, so it adds only a handful of draw calls.
import * as THREE from "three";
import type { BuildingData, BuildingKind, Pt, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import type { DoorInfo, Town } from "./town";
import { type GlowMap, type GlowUniforms, applyGlow } from "./lights";
import { C, Chunked, PAINT, Proto, deform, place, rod, sphere, type Part } from "./mesh";
import { rng, signedArea } from "./util";
import { addThinPole } from "./thinSolids"; // (solid2)
import { addSeat } from "./seats"; // (sit)
import { applyFlagCloth, flagDepthMaterial, hookFlagMesh } from "../render/flagCloth";
import { pennantTexture, registerPoleFlag, setFlagSimMaterial } from "../render/flagSim"; // (flagfix) near pennants as simulated cloth
import { placedYard } from "./placed"; // (things) yard props that do something (src/things)

/** (sloped ground) lowest and highest terrain along a footprint's perimeter (sampled every ~2 m).
 * town.ts puts the floor at min(high, low + 2.5) + FLOOR_RAISE; wall items here follow it. */
export function footprintRange(pts: Pt[], hf: { heightAt(x: number, z: number): number }): { low: number; high: number } {
  let low = Infinity,
    high = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % pts.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < steps; k++) {
      const h = hf.heightAt(ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps);
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }
  return { low, high };
}

/** (flags) pennant cloth: fly length (m) and hoist height above the ground on the yard flagpole. */
const PENNANT_L = 3.2;
const PENNANT_Y = 8.75;

// Smaller chunks than props.ts: yard clutter is small, so it can be culled tighter around the camera.
const CHUNK = 150;
const NEAR_RANGE = 280;
const FAR_RANGE = 750;
const GLOW_RANGE = 450;
/** View-distance multiplier for yard props, set by the graphics quality tier (src/render/quality.ts). */
export const yardRange = { scale: 1 };

const SNOW = C("#eef3fa");
const SNOW2 = C("#dde5ef");
const WOOD = C("#6b4a30");
const WOOD_D = C("#3f2c1e");
const WOOD_L = C("#9a7650");
const PILE = C("#5b4129");
const STONE = C("#5c6066");
const DARK = C("#1d1f22");
const METAL = C("#5e6a74");
const ICE = C("#bfe0f2");
const TRIM = C("#e8e2d6");
const HIDE = C("#9a8670");
const HIDE_L = C("#d8cfc0");
const GREEN = C("#3a6044");
const WARM = [C("#ffd890"), C("#ffe2a8"), C("#ffc870")].map((c) => c.multiplyScalar(1.5));
const MULTI = [C("#ff3030"), C("#30ff60"), C("#3a7bff"), C("#ffd030"), C("#ff60d0")].map((c) => c.multiplyScalar(1.4));

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const pt = (geo: THREE.BufferGeometry, color: THREE.Color): Part => ({ geo, color });

/** Box with optional rotation (applied about its own centre before translation). */
function bx(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg?: number[]): THREE.BufferGeometry {
  const g = seg ? new THREE.BoxGeometry(w, h, d, seg[0], seg[1], seg[2]) : new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
}
function cy(rt: number, rb: number, h: number, seg: number, x = 0, y = 0, z = 0, open = false): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(rt, rb, h, seg, 1, open).translate(x, y, z);
}
/** Lumpy snow hemisphere w x h x d sitting on y = 0 (slightly sunk). */
function mound(w: number, h: number, d: number, seed: number, x = 0, z = 0, ws = 7, hs = 3): THREE.BufferGeometry {
  const r = rng(seed);
  const k = [r() * 6, r() * 6];
  const g = new THREE.SphereGeometry(1, ws, hs, 0, Math.PI * 2, 0, Math.PI / 2);
  return deform(g, (v) => {
    const s = 1 + 0.13 * Math.sin(v.x * 3.1 + k[0]) * Math.sin(v.z * 2.7 + k[1]);
    v.set((v.x * w * s) / 2, (v.y * s - 0.1) * h, (v.z * d * s) / 2);
  }).translate(x, 0, z);
}
/** Triangular prism (gable infill): base half-width hw, height h, extruded along x. */
function prism(hw: number, h: number, len: number, y: number): THREE.BufferGeometry {
  const s = new THREE.Shape([new THREE.Vector2(-hw, 0), new THREE.Vector2(hw, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false })
    .translate(0, 0, -len / 2)
    .rotateY(Math.PI / 2)
    .translate(0, y, 0);
}
/** Gable roof along x with snow load: slabs from ridge (y = top) down past the walls (half depth hd). */
function gable(len: number, hd: number, wallTop: number, rise: number, color: THREE.Color, over = 0.3): Part[] {
  const a = Math.atan2(rise, hd);
  const run = hd + over;
  const L = run / Math.cos(a);
  const top = wallTop + rise;
  const out: Part[] = [];
  for (const sd of [1, -1]) {
    const cz = (sd * run) / 2,
      cyy = top - (run * Math.tan(a)) / 2;
    out.push(pt(bx(len + 0.3, 0.08, L, 0, cyy, cz, sd * a), color));
    out.push(pt(bx(len + 0.36, 0.14, L * 0.98, 0, cyy + 0.11 / Math.cos(a), cz, sd * a), SNOW));
  }
  return out;
}

// ---------------------------------------------------------------- prototypes (front = +z, x along a wall)

function woodpileProto(roofed: boolean): Proto {
  const p: Part[] = [pt(bx(2.4, 1.25, 0.5, 0, 0.58, 0), PILE)];
  const r = rng(roofed ? 5 : 6);
  const ends = [C("#c9a06a"), C("#b88c58"), C("#d6b17e")];
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 6; col++) {
      const x = -0.98 + col * 0.38 + (row % 2) * 0.12 + (r() - 0.5) * 0.05;
      if (x > 1.05) continue;
      const g = new THREE.CircleGeometry(0.16 + r() * 0.03, 5).rotateZ(r() * 6).translate(x, 0.24 + row * 0.38, 0.255 + r() * 0.02);
      p.push(pt(g, ends[Math.floor(r() * 3)]));
    }
  if (roofed) {
    p.push(pt(bx(2.7, 0.06, 0.95, 0, 1.38, 0.1, 0.18), WOOD_D));
    p.push(pt(bx(2.74, 0.16, 0.93, 0, 1.49, 0.1, 0.18), SNOW));
    for (const x of [-1.25, 1.25]) p.push(pt(bx(0.08, 1.4, 0.08, x, 0.68, 0.3), WOOD_D));
  } else {
    p.push(
      pt(
        deform(bx(2.4, 0.22, 0.56, 0, 1.3, 0, 0, 0, 0, [4, 1, 1]), (v) => (v.y += 0.06 * Math.sin(v.x * 4))),
        SNOW,
      ),
    );
  }
  return new Proto(p);
}

function shedProto(): Proto {
  const w = 2.6,
    d = 2.0,
    h = 2.1;
  const p: Part[] = [
    pt(bx(w, h + 0.3, d, 0, h / 2 - 0.15, 0), PAINT),
    pt(prism(d / 2, 0.8, w, h), PAINT),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => pt(bx(0.1, h + 0.3, 0.1, (sx * w) / 2, h / 2 - 0.15, (sz * d) / 2), TRIM))),
    pt(bx(0.9, 1.8, 0.06, 0.45, 0.9, d / 2 + 0.02), C("#3a2a1e")),
    pt(bx(1.02, 0.08, 0.08, 0.45, 1.84, d / 2 + 0.04), TRIM),
    pt(bx(0.5, 0.4, 0.04, -0.7, 1.3, d / 2 + 0.02), C("#1b2433")),
    ...gable(w, d / 2, h, 0.8, WOOD_D),
  ];
  return new Proto(p);
}

function outhouseProto(): Proto {
  return new Proto([
    pt(bx(1.2, 2.4, 1.2, 0, 0.95, 0), PAINT),
    pt(bx(1.5, 0.08, 1.6, 0, 2.2, 0.05, -0.2), WOOD_D),
    pt(bx(1.54, 0.16, 1.58, 0, 2.32, 0.05, -0.2), SNOW),
    pt(bx(0.72, 1.75, 0.05, 0, 0.92, 0.62), WOOD),
    pt(bx(0.13, 0.13, 0.03, 0, 1.6, 0.65, 0, 0, Math.PI / 4), DARK),
    pt(bx(0.04, 0.12, 0.05, 0.27, 0.95, 0.66), DARK),
  ]);
}

function tarpSledProto(): Proto {
  const tarp = deform(bx(1.15, 0.85, 2.6, 0, 0.42, 0, 0, 0, 0, [3, 2, 4]), (v) => {
    const t = Math.max(0, v.y / 0.85);
    v.x *= 1 - 0.22 * t;
    v.z *= 1 - 0.12 * t;
    v.x += 0.035 * Math.sin(v.z * 5.3);
    v.y += 0.05 * Math.sin(v.x * 7 + v.z * 3) * t;
  });
  const snow = deform(bx(0.95, 0.2, 2.25, 0, 0.9, 0, 0, 0, 0, [2, 1, 3]), (v) => {
    v.y += 0.06 * Math.sin(v.z * 3.1) - 0.05 * Math.abs(v.x);
  });
  return new Proto([
    pt(tarp, PAINT),
    pt(snow, SNOW),
    pt(bx(0.12, 0.05, 0.55, -0.45, 0.04, 1.45), DARK),
    pt(bx(0.12, 0.05, 0.55, 0.45, 0.04, 1.45), DARK),
    pt(bx(0.12, 0.05, 0.2, -0.45, 0.1, 1.75, -0.6), DARK),
    pt(bx(0.12, 0.05, 0.2, 0.45, 0.1, 1.75, -0.6), DARK),
    pt(rod(V(-0.5, 0.15, -1.25), V(0.5, 0.12, -1.3), 0.012, 3), C("#e0c040")),
    pt(mound(1.6, 0.25, 3.0, 3), SNOW2),
  ]);
}

function logBench(m: THREE.Matrix4, hide: THREE.Color): Part[] {
  const p: Part[] = [
    pt(
      cy(0.18, 0.18, 1.6, 5)
        .rotateZ(Math.PI / 2)
        .translate(0, 0.38, 0),
      WOOD,
    ),
    pt(bx(0.25, 0.3, 0.25, -0.55, 0.12, 0), WOOD_D),
    pt(bx(0.25, 0.3, 0.25, 0.55, 0.12, 0), WOOD_D),
    pt(bx(0.8, 0.04, 0.46, -0.1, 0.56, 0.02), hide),
    pt(bx(0.8, 0.2, 0.03, -0.1, 0.47, 0.24, 0.15), hide),
    pt(bx(0.36, 0.07, 0.3, 0.6, 0.56, 0), SNOW),
  ];
  for (const q of p) q.geo.applyMatrix4(m);
  return p;
}

function firepitProto(cold: boolean): Proto {
  const p: Part[] = [
    pt(
      deform(cy(0.72, 0.8, 0.34, 8, 0, 0.1, 0, true), (v) => (v.y += 0.04 * Math.sin(Math.atan2(v.x, v.z) * 5))),
      STONE,
    ),
    pt(cy(0.6, 0.6, 0.3, 8, 0, 0.1, 0, true), C("#3a3d42")),
    pt(cy(0.62, 0.62, 0.04, 8, 0, cold ? 0.2 : 0.1, 0), cold ? SNOW : C("#2a2624")),
  ];
  if (!cold)
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      p.push(pt(rod(V(Math.sin(a) * 0.45, 0.12, Math.cos(a) * 0.45), V(0, 0.45, 0), 0.05, 4), C("#2e2018")));
    }
  const m = new THREE.Matrix4();
  const hides = [HIDE, HIDE_L, C("#7a6a58")];
  for (let i = 0; i < 3; i++) {
    const a = 0.3 + (i * Math.PI * 2) / 3 + (i === 2 ? 0.4 : 0);
    // bench faces the fire: local +z towards the centre
    m.makeRotationY(a + Math.PI).setPosition(Math.sin(a) * 2.0, 0, Math.cos(a) * 2.0);
    p.push(...logBench(m, hides[i]));
  }
  return new Proto(p);
}
function embersProto(): Proto {
  return new Proto([pt(bx(0.5, 0.04, 0.5, 0, 0.14, 0, 0, Math.PI / 4), C("#ff5a1a")), pt(bx(0.26, 0.06, 0.26, 0, 0.17, 0, 0, 0.3), C("#ffb050"))]);
}

function kotaProto(): Proto {
  const tilt = Math.atan2((2.0 - 0.22) * Math.cos(Math.PI / 6), 3.0);
  return new Proto([
    pt(cy(0.22, 2.0, 3.0, 6, 0, 1.5, 0, true).rotateY(Math.PI / 6), WOOD),
    pt(cy(0.28, 1.0, 1.25, 6, 0, 2.43, 0, true).rotateY(Math.PI / 6), SNOW),
    pt(cy(2.12, 2.3, 0.4, 6, 0, 0.1, 0, true).rotateY(Math.PI / 6), SNOW),
    pt(bx(0.78, 1.45, 0.08, 0, 0.75, 1.38, -tilt), WOOD_D),
    pt(bx(0.86, 0.06, 0.1, 0, 1.48, 1.0, -tilt), TRIM),
    pt(cy(0.08, 0.08, 0.7, 6, 0, 3.25, 0), DARK),
    pt(cy(0.1, 0.1, 0.06, 6, 0, 3.62, 0), SNOW),
  ]);
}

function hideBenchProto(): Proto {
  return new Proto([
    pt(bx(1.6, 0.06, 0.42, 0, 0.45, 0), WOOD_L),
    pt(bx(0.06, 0.45, 0.38, -0.7, 0.22, 0), WOOD_D),
    pt(bx(0.06, 0.45, 0.38, 0.7, 0.22, 0), WOOD_D),
    pt(bx(0.75, 0.035, 0.5, -0.3, 0.49, 0.04), HIDE),
    pt(bx(0.75, 0.2, 0.03, -0.3, 0.4, 0.29, 0.12), HIDE),
    pt(bx(0.5, 0.04, 0.46, 0.38, 0.5, 0.02), HIDE_L),
    pt(bx(0.5, 0.16, 0.03, 0.38, 0.42, 0.26, 0.12), HIDE_L),
    pt(mound(1.8, 0.2, 0.6, 9), SNOW2),
  ]);
}

function skisProto(): Proto {
  const p: Part[] = [];
  const cols = [C("#d12a2a"), C("#1f5fd1"), C("#e8e8e8"), C("#f2c200")];
  for (let i = 0; i < 2; i++) {
    const x = -0.35 + i * 0.6;
    for (const dx of [-0.06, 0.06]) p.push(pt(bx(0.07, 1.75, 0.02, x + dx, 0.85, 0.1, -0.12), cols[i * 2]));
    p.push(pt(bx(0.2, 0.08, 0.06, x, 0.6, 0.12), DARK));
    for (const dx of [-0.12, 0.14]) p.push(pt(rod(V(x + dx + 0.18, 0.0, 0.25), V(x + dx + 0.12, 1.25, 0.05), 0.012, 3), METAL));
  }
  p.push(pt(mound(1.4, 0.25, 0.5, 11), SNOW));
  return new Proto(p);
}

function shovelPileProto(kind: number): Proto {
  const p: Part[] = [pt(mound(2.0, 0.95, 1.6, 20 + kind), SNOW2)];
  if (kind === 0) {
    p.push(pt(rod(V(0.25, 0.55, 0.1), V(0.45, 1.65, 0.35), 0.02, 4), WOOD_L));
    p.push(pt(bx(0.14, 0.04, 0.04, 0.45, 1.66, 0.35), DARK));
    p.push(pt(bx(0.38, 0.03, 0.45, 0.22, 0.6, 0.05, 1.1, 0, -0.2), PAINT));
  } else {
    // snow pusher (lumikola) leaning against the pile
    p.push(pt(bx(0.8, 0.45, 0.03, 0, 0.25, 1.05, -0.35), PAINT));
    p.push(pt(rod(V(-0.22, 0.4, 1.0), V(-0.22, 1.25, 0.45), 0.018, 4), METAL));
    p.push(pt(rod(V(0.22, 0.4, 1.0), V(0.22, 1.25, 0.45), 0.018, 4), METAL));
    p.push(pt(rod(V(-0.26, 1.25, 0.45), V(0.26, 1.25, 0.45), 0.02, 4), DARK));
  }
  return new Proto(p);
}

function mailboxProto(n: number): Proto {
  const cols = [C("#2f6b3a"), C("#a32a22"), C("#8a9096"), C("#1f3f6e"), C("#c9a24a")];
  const p: Part[] = [];
  const span = (n - 1) * 0.45;
  if (n === 1) p.push(pt(bx(0.09, 1.2, 0.09, 0, 0.5, -0.1), WOOD_D));
  else {
    for (const x of [-span / 2 - 0.25, span / 2 + 0.25]) p.push(pt(bx(0.09, 1.2, 0.09, x, 0.5, -0.1), WOOD_D));
    p.push(pt(bx(span + 0.7, 0.08, 0.12, 0, 1.08, -0.1), WOOD_D));
  }
  for (let i = 0; i < n; i++) {
    const x = -span / 2 + i * 0.45;
    const c = n === 1 ? PAINT : cols[(i * 3 + n) % cols.length];
    p.push(pt(bx(0.32, 0.32, 0.44, x, 1.28, 0), c));
    p.push(
      pt(
        cy(0.16, 0.16, 0.44, 6, 0, 0, 0)
          .rotateX(Math.PI / 2)
          .translate(x, 1.44, 0),
        c,
      ),
    );
    p.push(pt(bx(0.26, 0.08, 0.4, x, 1.62, 0), SNOW));
    p.push(pt(bx(0.18, 0.03, 0.02, x, 1.36, 0.225), DARK));
  }
  const pr = new Proto(p);
  if (n > 1) MAILBOX_HALF.set(pr, span / 2 + 0.25); // (solid2) where the end posts stand
  return pr;
}
/** (solid2) mailbox rack proto -> half distance between its two posts */
const MAILBOX_HALF = new WeakMap<Proto, number>();

function bikeParts(col: THREE.Color, buried: boolean, seed: number, m?: THREE.Matrix4): Part[] {
  const c = buried ? 0.12 : 0.34;
  const wheel = () => new THREE.TorusGeometry(0.33, 0.022, 3, 8);
  const rear = V(-0.52, c, 0),
    front = V(0.52, c, 0),
    seat = V(-0.22, c + 0.55, 0),
    bb = V(-0.05, c + 0.02, 0),
    head = V(0.38, c + 0.58, 0);
  const R = (a: THREE.Vector3, b: THREE.Vector3, r = 0.02) => pt(rod(a, b, r, 4), col);
  const p: Part[] = [
    pt(wheel().translate(rear.x, rear.y, 0), DARK),
    pt(wheel().translate(front.x, front.y, 0), DARK),
    R(rear, seat),
    R(seat, bb),
    R(bb, rear),
    R(seat, head),
    R(bb, head),
    R(head, front),
    R(head, V(0.36, c + 0.76, 0)),
    pt(rod(V(0.36, c + 0.76, -0.24), V(0.36, c + 0.76, 0.24), 0.015, 4), DARK),
    pt(bx(0.22, 0.05, 0.12, seat.x - 0.02, seat.y + 0.06, 0), DARK),
    pt(bx(0.24, 0.06, 0.14, seat.x - 0.02, seat.y + 0.11, 0), SNOW),
    pt(rod(V(seat.x, seat.y + 0.03, 0), V(head.x, head.y + 0.03, 0), 0.032, 4), SNOW),
  ];
  if (buried) p.push(pt(mound(1.8, 0.34, 0.85, seed), SNOW));
  if (m) for (const q of p) q.geo.applyMatrix4(m);
  return p;
}
function buriedBikeProto(seed: number): Proto {
  return new Proto(bikeParts(PAINT, true, seed, new THREE.Matrix4().makeRotationX(0.18)));
}
function bikeShelterProto(): Proto {
  const p: Part[] = [];
  for (const x of [-1.6, 1.6]) for (const z of [-0.8, 0.8]) p.push(pt(bx(0.08, 2.2, 0.08, x, 1.0, z), METAL));
  p.push(pt(bx(3.6, 0.08, 2.0, 0, 2.15, 0, -0.08), METAL));
  p.push(pt(bx(3.64, 0.16, 1.98, 0, 2.27, 0, -0.08), SNOW));
  p.push(pt(bx(3.3, 0.06, 0.06, 0, 0.3, -0.6), METAL));
  const cols = [C("#d12a2a"), C("#1f5fd1"), C("#222"), C("#e8e8e8"), C("#2a8a3a")];
  const m = new THREE.Matrix4();
  for (let i = 0; i < 3; i++) {
    m.makeRotationY(Math.PI / 2).setPosition(-1.1 + i * 1.0, 0, 0);
    p.push(...bikeParts(cols[(i * 2 + 1) % cols.length], false, 0, m));
  }
  p.push(pt(mound(4.2, 0.18, 2.6, 31), SNOW2));
  return new Proto(p);
}

function carpetRackProto(): Proto {
  return new Proto([
    pt(cy(0.045, 0.045, 2.0, 5, -1.4, 1.0, 0, true), METAL),
    pt(cy(0.045, 0.045, 2.0, 5, 1.4, 1.0, 0, true), METAL),
    pt(rod(V(-1.45, 1.9, 0), V(1.45, 1.9, 0), 0.035, 5), METAL),
    pt(rod(V(-1.4, 1.25, 0), V(1.4, 1.25, 0), 0.03, 5), METAL),
    pt(bx(2.86, 0.06, 0.08, 0, 1.95, 0), SNOW),
    pt(bx(2.76, 0.05, 0.07, 0, 1.29, 0), SNOW),
    pt(bx(1.1, 0.03, 0.6, 0.3, 1.92, 0.0), C("#7a2a30")), // forgotten rug, frozen stiff
    pt(bx(1.1, 0.55, 0.03, 0.3, 1.66, 0.3), C("#7a2a30")),
  ]);
}

function laundryProto(seed: number): Proto {
  const r = rng(seed);
  const p: Part[] = [];
  for (const x of [-2, 2]) {
    p.push(pt(cy(0.05, 0.05, 2.0, 5, x, 1.0, 0, true), METAL));
    p.push(pt(bx(0.06, 0.06, 1.0, x, 1.95, 0), METAL));
    p.push(pt(bx(0.08, 0.06, 1.0, x, 2.0, 0), SNOW));
  }
  for (const z of [-0.35, 0, 0.35]) p.push(pt(bx(4.0, 0.012, 0.012, 0, 1.93, z), C("#dddddd")));
  const cols = ["#e8e8e8", "#d12a2a", "#3a7bff", "#f2c200", "#6bb36b", "#f0a0b0", "#2a2c30", "#ffffff"].map((c) => C(c));
  for (const z of [-0.35, 0.35]) {
    let x = -1.7 + r() * 0.3;
    while (x < 1.4) {
      const kind = r();
      const col = cols[Math.floor(r() * cols.length)];
      if (kind < 0.4) {
        // towel
        const w = 0.45 + r() * 0.2,
          h = 0.7 + r() * 0.25;
        p.push(pt(bx(w, h, 0.03, x + w / 2, 1.93 - h / 2, z, 0, 0, (r() - 0.5) * 0.08), col));
        x += w + 0.15;
      } else if (kind < 0.75) {
        // shirt, frozen with sleeves out
        p.push(pt(bx(0.5, 0.62, 0.04, x + 0.35, 1.6, z), col));
        p.push(pt(bx(0.92, 0.16, 0.04, x + 0.35, 1.82, z, 0, 0, (r() - 0.5) * 0.2), col));
        x += 0.85;
      } else {
        // sheet
        const w = 1.0 + r() * 0.3;
        p.push(pt(bx(w, 1.05, 0.03, x + w / 2, 1.4, z, 0, 0, 0.03), col));
        x += w + 0.15;
      }
    }
  }
  return new Proto(p);
}

function flagpoleProto(): Proto {
  return new Proto([
    pt(bx(0.34, 0.25, 0.34, 0, 0.1, 0), C("#9a9ea4")),
    pt(cy(0.04, 0.065, 9, 6, 0, 4.5, 0, true), C("#f2f2f2")),
    pt(sphere(0.08, 6, 4, 0, 9.05, 0), C("#d4b04a")),
  ]);
}
/** (flags) The pennant as flat tapered cloth in the pole frame (hoist at x = 0.05, centre height 0); the
 *  flutter shader (render/flagCloth.ts) swings it downwind. Placed with put() via Item.cloth. */
function pennantProto(): Proto {
  const pennant = (h: number, t: number) =>
    deform(bx(PENNANT_L, h, t, 0.05 + PENNANT_L / 2, 0, 0, 0, 0, 0, [12, 1, 1]), (v) => {
      v.y *= 1 - ((v.x - 0.05) / PENNANT_L) * 0.9;
    });
  return new Proto([pt(pennant(0.42, 0.02), C("#f6f6f6")), pt(pennant(0.2, 0.035), C("#1f4fa8"))]);
}

function picnicProto(): Proto {
  const p: Part[] = [pt(bx(1.8, 0.05, 0.75, 0, 0.75, 0), WOOD), pt(bx(1.8, 0.05, 0.3, 0, 0.45, -0.62), WOOD), pt(bx(1.8, 0.05, 0.3, 0, 0.45, 0.62), WOOD)];
  for (const x of [-0.7, 0.7]) {
    p.push(pt(bx(0.07, 1.0, 0.07, x, 0.38, -0.25, 0.55), WOOD_D));
    p.push(pt(bx(0.07, 1.0, 0.07, x, 0.38, 0.25, -0.55), WOOD_D));
    p.push(pt(bx(0.07, 0.06, 1.55, x, 0.4, 0), WOOD_D));
  }
  const lump = (g: THREE.BufferGeometry, s: number) => deform(g, (v) => (v.y += v.y > 0.5 ? 0.04 * Math.sin(v.x * 5 + s) * Math.cos(v.z * 4) : 0));
  p.push(pt(lump(bx(1.84, 0.2, 0.8, 0, 0.87, 0, 0, 0, 0, [4, 1, 2]), 1), SNOW));
  p.push(pt(lump(bx(1.84, 0.12, 0.33, 0, 0.53, -0.62, 0, 0, 0, [3, 1, 1]), 2), SNOW));
  p.push(pt(lump(bx(1.84, 0.12, 0.33, 0, 0.53, 0.62, 0, 0, 0, [3, 1, 1]), 3), SNOW));
  p.push(pt(mound(2.6, 0.22, 2.1, 41), SNOW2));
  return new Proto(p);
}

function grillProto(): Proto {
  const bowl = new THREE.SphereGeometry(0.3, 8, 3, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, 0.78, 0);
  const lid = new THREE.SphereGeometry(0.3, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1).translate(0, 0.8, 0);
  const cap = new THREE.SphereGeometry(0.25, 8, 2, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.94, 0);
  const p: Part[] = [pt(bowl, DARK), pt(lid, DARK), pt(cap, SNOW), pt(sphere(0.035, 4, 3, 0, 1.05, 0), METAL)];
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    p.push(pt(rod(V(Math.sin(a) * 0.2, 0.65, Math.cos(a) * 0.2), V(Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35), 0.015, 3), METAL));
  }
  return new Proto(p);
}

function swingProto(): Proto {
  const p: Part[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(pt(rod(V(sx * 1.5, 2.25, 0), V(sx * 1.62, 0, sz * 0.85), 0.04, 5), PAINT));
  p.push(pt(rod(V(-1.6, 2.25, 0), V(1.6, 2.25, 0), 0.05, 6), PAINT));
  p.push(pt(bx(3.1, 0.06, 0.09, 0, 2.32, 0), SNOW));
  for (const x of [-0.6, 0.6]) {
    for (const dx of [-0.2, 0.2]) p.push(pt(rod(V(x + dx, 2.22, 0), V(x + dx, 0.48, 0), 0.008, 3), METAL));
    p.push(pt(bx(0.46, 0.04, 0.2, x, 0.46, 0), DARK));
    p.push(pt(bx(0.4, 0.06, 0.18, x, 0.51, 0), SNOW));
  }
  return new Proto(p);
}

function wasteShelterProto(): Proto {
  const p: Part[] = [
    pt(bx(3.0, 1.6, 0.08, 0, 0.8, -0.75), WOOD),
    pt(bx(0.08, 1.6, 1.5, -1.5, 0.8, 0), WOOD),
    pt(bx(0.08, 1.6, 1.5, 1.5, 0.8, 0), WOOD),
    pt(bx(3.3, 0.1, 1.9, 0, 1.72, 0.05, -0.1), WOOD_D),
    pt(bx(3.34, 0.18, 1.86, 0, 1.85, 0.05, -0.1), SNOW),
  ];
  for (const y of [0.4, 0.8, 1.2]) p.push(pt(bx(3.0, 0.03, 0.1, 0, y, -0.7), WOOD_D));
  const cols = [C("#2f6b3a"), C("#6b7075"), C("#2f5d9e"), C("#8a5a2a")];
  for (let i = 0; i < 3; i++) {
    const x = -0.95 + i * 0.95;
    p.push(pt(bx(0.75, 1.0, 0.8, x, 0.5, -0.2), cols[i]));
    p.push(pt(bx(0.8, 0.06, 0.85, x, 1.03, -0.2, -0.05), cols[i].clone().multiplyScalar(0.7)));
  }
  return new Proto(p);
}

function bushProto(seed: number): Proto {
  const r = rng(seed);
  const p: Part[] = [];
  const n = 2 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const x = (r() - 0.5) * 1.4,
      z = (r() - 0.5) * 0.9,
      s = 0.7 + r() * 0.5;
    p.push(pt(mound(1.3 * s, 0.6 * s, 1.2 * s, seed * 10 + i, x, z, 6, 2), GREEN));
    p.push(pt(mound(1.1 * s, 1.05 * s, 1.0 * s, seed * 10 + i + 5, x + 0.03, z, 6, 2), SNOW));
  }
  return new Proto(p);
}
/** Little glowing bulbs scattered over a bush group of the same seed. */
function bushLightsProto(seed: number, multi: boolean): Proto {
  const r = rng(seed);
  const n = 2 + Math.floor(r() * 2);
  const blobs: number[][] = [];
  for (let i = 0; i < n; i++) blobs.push([(r() - 0.5) * 1.4, (r() - 0.5) * 0.9, 0.7 + r() * 0.5]);
  const q = rng(seed + 77);
  const pal = multi ? MULTI : WARM;
  const p: Part[] = [];
  for (const [x, z, s] of blobs)
    for (let k = 0; k < 6; k++) {
      const a = q() * Math.PI * 2,
        e = 0.25 + q() * 0.9;
      const bx0 = x + Math.cos(a) * Math.cos(e) * 0.56 * s,
        bz0 = z + Math.sin(a) * Math.cos(e) * 0.52 * s;
      const by = Math.sin(e) * 0.95 * s;
      p.push(pt(new THREE.OctahedronGeometry(0.045, 0).translate(bx0, by, bz0), pal[Math.floor(q() * pal.length)]));
    }
  return new Proto(p);
}

function spruceProto(): Proto {
  const p: Part[] = [pt(cy(0.06, 0.08, 0.5, 5, 0, 0.25, 0, true), WOOD_D)];
  const tiers = [
    [0.95, 1.0, 0.3],
    [0.72, 0.9, 0.95],
    [0.48, 0.8, 1.55],
    [0.26, 0.6, 2.05],
  ];
  for (const [rr, h, y] of tiers) {
    p.push(pt(cy(0, rr, h, 7, 0, y + h / 2, 0, true), GREEN));
    p.push(pt(cy(0, rr * 0.75, h * 0.55, 7, 0, y + h * 0.75, 0, true).rotateY(0.4), SNOW));
  }
  return new Proto(p);
}
function spruceLightsProto(multi: boolean): Proto {
  const pal = multi ? MULTI : WARM;
  const p: Part[] = [];
  const n = 22;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const y = 0.45 + t * 2.0;
    const rad = 0.95 * (1 - t * 0.85) + 0.04;
    const a = t * Math.PI * 7;
    p.push(pt(new THREE.OctahedronGeometry(0.05, 0).translate(Math.sin(a) * rad, y, Math.cos(a) * rad), pal[i % pal.length]));
  }
  p.push(pt(new THREE.OctahedronGeometry(0.1, 0).translate(0, 2.72, 0), C("#fff2b0").multiplyScalar(1.5)));
  return new Proto(p);
}

function iceLanternProto(): Proto {
  return new Proto([pt(cy(0.12, 0.15, 0.36, 7, 0, 0.17, 0), ICE), pt(mound(0.5, 0.12, 0.5, 51, 0, 0, 6), SNOW)]);
}
function candleProto(y: number, s = 1): Proto {
  return new Proto([pt(bx(0.06 * s, 0.1 * s, 0.06 * s, 0, y, 0, 0, Math.PI / 4), C("#ffcf70").multiplyScalar(1.4))]);
}

function snowLanternProto(): Proto {
  // lumilyhty: a cone of stacked snowballs, a candle glowing between them
  const g = deform(new THREE.CylinderGeometry(0.12, 0.46, 0.95, 10, 4, true).translate(0, 0.47, 0), (v) => {
    const a = Math.atan2(v.x, v.z);
    const s = 1 + 0.16 * Math.abs(Math.sin(a * 5 + Math.floor(v.y * 4.2) * 1.3)) - 0.06;
    v.x *= s;
    v.z *= s;
  });
  return new Proto([pt(g, SNOW), pt(sphere(0.13, 6, 4, 0, 0.98, 0), SNOW)]);
}
function snowLanternGlowProto(): Proto {
  const p: Part[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    p.push(pt(bx(0.11, 0.09, 0.02, Math.sin(a) * 0.36, 0.38, Math.cos(a) * 0.36, 0, a), C("#ffb860").multiplyScalar(1.4)));
  }
  return new Proto(p);
}

function satDishProto(): Proto {
  return new Proto([
    pt(bx(0.12, 0.2, 0.03, 0, 0, 0.015), METAL),
    pt(bx(0.04, 0.04, 0.45, 0, 0, 0.23), METAL),
    pt(
      cy(0.32, 0.05, 0.1, 9, 0, 0, 0)
        .rotateX(Math.PI / 2 - 0.6)
        .translate(0, 0.08, 0.5),
      C("#d8dadc"),
    ),
    pt(rod(V(0, -0.1, 0.48), V(0, 0.05, 0.82), 0.012, 3), METAL),
    pt(bx(0.3, 0.05, 0.12, 0, -0.12, 0.6, -0.6), SNOW),
  ]);
}
function thermometerProto(): Proto {
  return new Proto([pt(bx(0.13, 0.4, 0.02, 0, 0, 0.012), C("#f4f4f4")), pt(bx(0.02, 0.26, 0.012, 0, -0.03, 0.026), C("#c8231c"))]);
}
function antlersProto(): Proto {
  const bone = C("#d9ccb0");
  const p: Part[] = [pt(bx(0.3, 0.22, 0.04, 0, 0, 0.02), WOOD_D)];
  for (const s of [-1, 1]) {
    const b = V(s * 0.08, 0.02, 0.06),
      m = V(s * 0.38, 0.32, 0.18),
      t = V(s * 0.5, 0.75, 0.1);
    p.push(pt(rod(b, m, 0.025, 4), bone), pt(rod(m, t, 0.02, 4), bone));
    p.push(pt(rod(m, V(s * 0.25, 0.62, 0.22), 0.015, 3), bone));
    p.push(pt(rod(V(s * 0.45, 0.55, 0.14), V(s * 0.66, 0.68, 0.18), 0.015, 3), bone));
  }
  return new Proto(p);
}

function pulkkaProto(): Proto {
  const tub = deform(new THREE.BoxGeometry(0.5, 0.16, 0.95, 2, 1, 4).translate(0, 0.08, 0), (v) => {
    const f = Math.max(0, v.z - 0.2) / 0.27;
    v.y += 0.14 * f * f;
    v.x *= 1 - 0.15 * f;
  });
  return new Proto([pt(tub, PAINT), pt(rod(V(0, 0.28, 0.48), V(0.35, 0.02, 1.0), 0.008, 3), C("#f2f2f2")), pt(bx(0.4, 0.04, 0.5, 0, 0.17, -0.15), SNOW)]);
}

function ahkioProto(): Proto {
  const hull = deform(new THREE.BoxGeometry(0.7, 0.32, 2.0, 2, 1, 4).translate(0, 0.16, 0), (v) => {
    const f = Math.max(0, v.z) / 1.0;
    v.x *= 1 - 0.55 * f * f;
    v.y += 0.25 * f * f * f;
  });
  return new Proto([
    pt(hull, C("#7a5232")),
    pt(bx(0.5, 0.04, 1.2, 0, 0.33, -0.2), HIDE),
    pt(bx(0.46, 0.08, 0.6, 0, 0.36, -0.45), SNOW),
    pt(rod(V(0, 0.3, 1.0), V(0.3, 0.02, 1.8), 0.012, 3), C("#c8a060")),
  ]);
}

function snowmanProto(): Proto {
  const lump = (g: THREE.BufferGeometry, s: number) => deform(g, (v) => v.multiplyScalar(1 + 0.05 * Math.sin(v.x * 9 + s) * Math.sin(v.z * 7 + s * 2)));
  const p: Part[] = [
    pt(lump(sphere(0.48, 8, 5), 1).translate(0, 0.4, 0), SNOW),
    pt(lump(sphere(0.34, 7, 5), 2).translate(0, 1.0, 0), SNOW),
    pt(lump(sphere(0.24, 7, 5), 3).translate(0, 1.5, 0), SNOW),
    pt(new THREE.TorusGeometry(0.25, 0.06, 3, 8).rotateX(Math.PI / 2).translate(0, 1.28, 0), PAINT),
    pt(bx(0.1, 0.35, 0.03, 0.15, 1.1, 0.3, 0.2), PAINT),
    pt(new THREE.ConeGeometry(0.04, 0.26, 5).rotateX(Math.PI / 2).translate(0, 1.5, 0.34), C("#ff7a12")),
    pt(cy(0.17, 0.22, 0.22, 7, 0, 1.78, 0), C("#3a6fb0")), // upturned bucket
    pt(rod(V(0.4, 0, 0.15), V(0.32, 1.5, 0.05), 0.02, 4), WOOD_L),
    pt(cy(0.02, 0.16, 0.4, 6, 0.41, 0.15, 0.16), C("#b08a40")),
  ];
  for (const ex of [-0.08, 0.08]) p.push(pt(sphere(0.03, 4, 3, ex, 1.57, 0.22), DARK));
  return new Proto(p);
}

function snowFortProto(): Proto {
  const p: Part[] = [];
  const r = rng(61);
  for (let i = 0; i < 7; i++) {
    const a = -1.4 + (i * 2.8) / 6;
    const h = 0.5 + r() * 0.3;
    p.push(
      pt(
        deform(bx(0.75, h, 0.45, 0, h / 2, 0, 0, a, 0, [2, 2, 1]), (v) => v.multiplyScalar(1 + 0.05 * Math.sin(v.x * 9 + i))).translate(
          Math.sin(a) * 1.2,
          0,
          Math.cos(a) * 1.2,
        ),
        SNOW,
      ),
    );
    if (i % 2 === 0) p.push(pt(bx(0.5, 0.35, 0.4, Math.sin(a) * 1.2, h + 0.16, Math.cos(a) * 1.2, 0, a + 0.3), SNOW2));
  }
  return new Proto(p);
}

function palletsProto(): Proto {
  const p: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const y = i * 0.15;
    p.push(pt(bx(1.2, 0.03, 0.8, 0, y + 0.135, 0, 0, i * 0.04), C("#b89868")));
    for (const z of [-0.35, 0, 0.35]) p.push(pt(bx(1.2, 0.1, 0.1, 0, y + 0.06, z, 0, i * 0.04), C("#9a7c52")));
  }
  p.push(pt(bx(1.24, 0.18, 0.84, 0, 0.84, 0, 0, 0.16), SNOW));
  return new Proto(p);
}

// ---------------------------------------------------------------- item table

type Mode = "wall" | "free" | "back" | "onwall" | "door" | "road";
interface Item {
  name: string;
  mode: Mode;
  /** footprint radius (free items) or half length along the wall (wall items) */
  r: number;
  /** depth from the wall (wall items) / height above ground (onwall) */
  d?: number;
  protos: Proto[];
  glow?: Proto[];
  paints?: string[];
  far?: boolean;
  /** collision: circle radius or [hw, hd] box in the prop frame */
  solid?: number | [number, number];
  /** (climb) height of its top (m): climbable / walk-on (absent = not climbable) */
  ch?: number;
  /** align to the building edge (rectangular things) instead of a random yaw */
  align?: boolean;
  light?: [number, number];
  /** glow proto index follows the proto index (bulbs matching a bush shape) */
  glowMatch?: boolean;
  /** only this proto index gets the glow (lit fire vs cold pits) */
  glowOnly?: number;
  /** (flags) fluttering cloth part: proto in the pole frame, hoist height above the ground */
  cloth?: { proto: Proto; y: number };
}

/** (sit) seats on yard props: hide benches against a wall, picnic table benches, swing seats (src/world/seats.ts) */
function yardSeats(name: string, x: number, z: number, y: number, yaw: number): void {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const at = (k: string, lx: number, lz: number, face: number, h: number, w: number) =>
    addSeat(`y:${name}:${Math.round(x * 10)}:${Math.round(z * 10)}:${k}`, x + lx * c + lz * s, z - lx * s + lz * c, y, face, h, w, true);
  if (name === "hideBenches")
    at("0", 0, -0.05, yaw + Math.PI, 0.5, 1.6); // front = local +z (away from the wall)
  else if (name === "picnicTables") {
    at("a", 0, 0.66, yaw, 0.55, 1.8); // facing the table
    at("b", 0, -0.66, yaw + Math.PI, 0.55, 1.8);
  } else if (name === "swings") for (const lx of [-0.6, 0.6]) at(lx < 0 ? "l" : "r", lx, 0, yaw + Math.PI, 0.5, 0.46);
}

/** (solid2) thin posts of yard props whose box / circle misses them: mailbox rack end posts, clothesline posts, swing legs */
function yardPosts(name: string, proto: Proto, x: number, z: number, yaw: number): void {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const post = (lx: number, lz: number, r: number, tag?: string) => addThinPole(x + lx * c + lz * s, z - lx * s + lz * c, r, tag, true);
  if (name === "mailboxRacks") {
    const half = MAILBOX_HALF.get(proto);
    if (half) for (const lx of [-half, half]) post(lx, -0.1, 0.06, "mailboxRack");
  } else if (name === "clotheslines") for (const lx of [-2, 2]) post(lx, 0, 0.06, "clothesline");
  else if (name === "swings") for (const lx of [-1.62, 1.62]) for (const lz of [-0.85, 0.85]) post(lx, lz, 0.05);
}

const SHED_PAINT = ["#8a2a1e", "#7a2c20", "#5b3a24", "#c9a24a", "#6d6f73", "#4f5d6e", "#8a2a1e"];
const BRIGHT = ["#d12a2a", "#1f5fd1", "#2bb673", "#ff8a00", "#e83a8a", "#f2c200"];

function buildItems() {
  const bushLights = [1, 2, 3, 4].map((s) => bushLightsProto(s, s % 2 === 0));
  const it = (o: Item) => o;
  return {
    woodpile: it({
      name: "woodpiles",
      mode: "wall",
      r: 1.25,
      d: 0.55,
      protos: [woodpileProto(true), woodpileProto(false)],
      solid: [1.25, 0.32],
      ch: 1.2 /* (climb) */,
      far: true,
    }),
    hideBench: it({ name: "hideBenches", mode: "wall", r: 0.85, d: 0.5, protos: [hideBenchProto()], solid: [0.8, 0.22], ch: 0.85 /* (climb) */ /* (solid) */ }),
    skis: it({ name: "leaningSkis", mode: "wall", r: 0.6, d: 0.4, protos: [skisProto()] }),
    thermo: it({ name: "thermometers", mode: "onwall", r: 0.2, d: 1.6, protos: [thermometerProto()] }),
    antlers: it({ name: "antlers", mode: "onwall", r: 0.6, d: 2.4, protos: [antlersProto()] }),
    dish: it({ name: "satDishes", mode: "onwall", r: 0.5, d: -1, protos: [satDishProto()] }),
    firepit: it({
      name: "firePits",
      mode: "back",
      r: 2.6,
      protos: [firepitProto(false), firepitProto(true), firepitProto(true)],
      glow: [embersProto()],
      glowOnly: 0,
      solid: 0.85,
      light: [4, 0.35],
    }),
    kota: it({ name: "kotas", mode: "back", r: 2.5, protos: [kotaProto()], solid: 2.0, far: true }),
    outhouse: it({
      name: "outhouses",
      mode: "back",
      r: 1.0,
      protos: [outhouseProto()],
      paints: SHED_PAINT,
      solid: [0.62, 0.62],
      ch: 2.4 /* (climb) */,
      align: true,
      far: true,
    }),
    shed: it({
      name: "sheds",
      mode: "back",
      r: 1.9,
      protos: [shedProto()],
      paints: SHED_PAINT,
      solid: [1.32, 1.02],
      ch: 2.6 /* (climb) */,
      align: true,
      far: true,
    }),
    tarpSled: it({
      name: "tarpedSnowmobiles",
      mode: "free",
      r: 1.5,
      protos: [tarpSledProto()],
      paints: ["#2f5d9e", "#3d6b3a", "#5a5f66", "#7a5a3a", "#1f3f6e"],
      solid: [0.6, 1.35],
      ch: 0.85 /* (climb) */,
      align: true,
    }),
    shovelPile: it({
      name: "shovelPiles",
      mode: "free",
      r: 1.1,
      protos: [shovelPileProto(0), shovelPileProto(1)],
      paints: ["#e07a10", "#1f5fd1", "#222222", "#d12a2a"],
      solid: 0.7,
    }),
    ahkio: it({ name: "ahkios", mode: "free", r: 1.1, protos: [ahkioProto()] }),
    pulkka: it({ name: "toboggans", mode: "free", r: 0.6, protos: [pulkkaProto()], paints: BRIGHT }),
    bush: it({ name: "bushes", mode: "free", r: 1.0, protos: [1, 2, 3, 4].map((s) => bushProto(s)) }),
    bushLit: it({
      name: "litBushes",
      mode: "free",
      r: 1.0,
      protos: [1, 2, 3, 4].map((s) => bushProto(s)),
      glow: bushLights,
      glowMatch: true,
      light: [2.5, 0.18],
    }),
    spruce: it({
      name: "litSpruces",
      mode: "free",
      r: 1.1,
      protos: [spruceProto()],
      glow: [spruceLightsProto(false), spruceLightsProto(true)],
      solid: 0.35,
      light: [3, 0.22],
    }),
    iceLanterns: it({ name: "iceLanterns", mode: "door", r: 0.3, protos: [iceLanternProto()], glow: [candleProto(0.2)], light: [1.6, 0.25] }),
    snowLantern: it({
      name: "snowLanterns",
      mode: "free",
      r: 0.6,
      protos: [snowLanternProto()],
      glow: [snowLanternGlowProto()],
      solid: 0.4,
      light: [2.2, 0.3],
    }),
    snowman: it({ name: "snowmen", mode: "free", r: 0.8, protos: [snowmanProto()], paints: BRIGHT, solid: 0.45, ch: 1.6 /* (climb) */ }),
    snowFort: it({ name: "snowForts", mode: "free", r: 1.6, protos: [snowFortProto()] }),
    grill: it({ name: "grills", mode: "free", r: 0.6, protos: [grillProto()], solid: 0.35 }),
    mailbox: it({ name: "mailboxes", mode: "road", r: 0.4, protos: [mailboxProto(1)], paints: ["#2f6b3a", "#a32a22", "#8a9096", "#1f3f6e"] }),
    mailboxes: it({ name: "mailboxRacks", mode: "road", r: 1.2, protos: [mailboxProto(3), mailboxProto(4), mailboxProto(5)] }),
    laundry: it({ name: "clotheslines", mode: "back", r: 2.3, protos: [laundryProto(1), laundryProto(2), laundryProto(3)], align: true }),
    flag: it({ name: "flagpoles", mode: "free", r: 0.6, protos: [flagpoleProto()], cloth: { proto: pennantProto(), y: PENNANT_Y }, solid: 0.15, far: true }),
    picnic: it({ name: "picnicTables", mode: "free", r: 1.4, protos: [picnicProto()], solid: [0.95, 0.85], ch: 0.75 /* (climb) */, align: true }),
    swing: it({
      name: "swings",
      mode: "back",
      r: 2.0,
      protos: [swingProto()],
      paints: ["#3b6fb0", "#d12a2a", "#2a8a3a", "#e0b020"],
      solid: [1.7, 0.2],
      align: true,
    }),
    carpetRack: it({
      name: "carpetRacks",
      mode: "back",
      r: 1.6,
      protos: [carpetRackProto()],
      solid: [1.45, 0.08],
      ch: 1.3 /* (climb) */ /* (solid) the rails are at chest height */,
      align: true,
    }),
    waste: it({
      name: "wasteShelters",
      mode: "free",
      r: 1.9,
      protos: [wasteShelterProto()],
      solid: [1.6, 0.85],
      ch: 1.95 /* (climb) */,
      align: true,
      far: true,
    }),
    bike: it({
      name: "buriedBikes",
      mode: "free",
      r: 0.9,
      protos: [buriedBikeProto(71), buriedBikeProto(72)],
      paints: ["#d12a2a", "#1f5fd1", "#222222", "#e8e8e8", "#2a8a3a", "#c9a24a"],
      align: true,
    }),
    bikeShelter: it({
      name: "bikeShelters",
      mode: "free",
      r: 2.1,
      protos: [bikeShelterProto()],
      solid: [1.75, 0.95],
      ch: 2.35 /* (climb) */,
      align: true,
      far: true,
    }),
    pallets: it({ name: "palletStacks", mode: "free", r: 0.9, protos: [palletsProto()], solid: 0.7, ch: 1.0 /* (climb) */ }),
  };
}
type Items = ReturnType<typeof buildItems>;
type ItemKey = keyof Items;

/** [item, probability, max count] per building kind. */
const TABLE: Record<BuildingKind, [ItemKey, number, number][]> = {
  cabin: [
    ["woodpile", 0.75, 1],
    ["hideBench", 0.3, 1],
    ["skis", 0.3, 1],
    ["thermo", 0.4, 1],
    ["antlers", 0.12, 1],
    ["firepit", 0.2, 1],
    ["kota", 0.07, 1],
    ["outhouse", 0.18, 1],
    ["shed", 0.3, 1],
    ["tarpSled", 0.2, 1],
    ["shovelPile", 0.45, 1],
    ["ahkio", 0.12, 1],
    ["pulkka", 0.18, 1],
    ["bush", 0.25, 2],
    ["bushLit", 0.12, 1],
    ["spruce", 0.18, 1],
    ["iceLanterns", 0.3, 1],
    ["snowLantern", 0.12, 1],
    ["snowman", 0.15, 1],
    ["snowFort", 0.06, 1],
    ["grill", 0.18, 1],
    ["mailbox", 0.3, 1],
    ["laundry", 0.05, 1],
  ],
  house: [
    ["woodpile", 0.6, 1],
    ["hideBench", 0.2, 1],
    ["thermo", 0.5, 1],
    ["dish", 0.3, 1],
    ["shed", 0.55, 1],
    ["tarpSled", 0.18, 1],
    ["shovelPile", 0.6, 1],
    ["pulkka", 0.35, 1],
    ["bike", 0.3, 1],
    ["bush", 0.5, 2],
    ["bushLit", 0.35, 1],
    ["spruce", 0.25, 1],
    ["iceLanterns", 0.3, 1],
    ["snowLantern", 0.15, 1],
    ["snowman", 0.2, 1],
    ["snowFort", 0.1, 1],
    ["grill", 0.35, 1],
    ["mailbox", 0.8, 1],
    ["laundry", 0.25, 1],
    ["flag", 0.3, 1],
    ["swing", 0.12, 1],
    ["picnic", 0.25, 1],
    ["firepit", 0.18, 1],
  ],
  apartments: [
    ["carpetRack", 0.6, 1],
    ["waste", 0.5, 1],
    ["bikeShelter", 0.4, 1],
    ["bike", 0.5, 2],
    ["picnic", 0.45, 1],
    ["swing", 0.35, 1],
    ["bush", 0.6, 3],
    ["bushLit", 0.3, 1],
    ["spruce", 0.2, 1],
    ["shovelPile", 0.6, 2],
    ["pulkka", 0.3, 2],
    ["dish", 0.5, 2],
    ["snowman", 0.15, 1],
    ["snowFort", 0.1, 1],
    ["flag", 0.1, 1],
    ["laundry", 0.1, 1],
    ["mailboxes", 0.2, 1],
  ],
  hotel: [
    ["bush", 0.6, 3],
    ["bushLit", 0.7, 3],
    ["spruce", 0.6, 2],
    ["iceLanterns", 0.7, 1],
    ["snowLantern", 0.5, 2],
    ["firepit", 0.35, 1],
    ["hideBench", 0.3, 2],
    ["picnic", 0.2, 1],
    ["flag", 0.6, 3],
    ["shovelPile", 0.4, 1],
    ["bikeShelter", 0.15, 1],
    ["waste", 0.3, 1],
    ["kota", 0.15, 1],
    ["skis", 0.4, 2],
  ],
  commercial: [
    ["bush", 0.4, 2],
    ["bushLit", 0.5, 2],
    ["spruce", 0.4, 1],
    ["shovelPile", 0.6, 2],
    ["waste", 0.4, 1],
    ["pallets", 0.3, 1],
    ["bike", 0.3, 2],
    ["flag", 0.3, 2],
    ["iceLanterns", 0.3, 1],
    ["snowLantern", 0.3, 1],
  ],
  industrial: [
    ["pallets", 0.6, 2],
    ["shovelPile", 0.7, 2],
    ["tarpSled", 0.3, 1],
    ["waste", 0.3, 1],
  ],
  other: [
    ["bush", 0.4, 2],
    ["shovelPile", 0.4, 1],
  ],
};

const SPREAD: Record<BuildingKind, number> = { cabin: 7, house: 8, apartments: 10, hotel: 10, commercial: 5, industrial: 6, other: 5 };

interface OccLike {
  hit(x: number, z: number, r: number): boolean;
  add(x: number, z: number, r: number): void;
}
interface Chunk {
  mesh: THREE.Mesh;
  cx: number;
  cz: number;
  range: number;
}

export class Yards {
  readonly group = new THREE.Group();
  readonly counts: Record<string, number> = {};
  private mat: THREE.MeshLambertMaterial;
  private chunks: Chunk[] = [];
  private near: Chunked;
  private far: Chunked;
  private glowB: Chunked;
  private clothB: Chunked; // (flags) pennants: aExtra = pole base + yaw for the flutter shader
  private clothMat: THREE.MeshLambertMaterial;
  private m = new THREE.Matrix4();
  private doorGrid = new Map<number, DoorInfo[]>();
  private col = new THREE.Color();

  constructor(
    private hf: Heightfield,
    f: WorldFeatures,
    private q: WorldQueries,
    town: Town,
    private occ: OccLike,
    private avoid: number[],
    private glow: GlowMap,
    glowU: GlowUniforms,
  ) {
    this.group.name = "yards";
    const t0 = performance.now();
    this.near = new Chunked(CHUNK, hf.half);
    this.far = new Chunked(CHUNK, hf.half);
    this.glowB = new Chunked(CHUNK, hf.half);
    this.clothB = new Chunked(CHUNK, hf.half, false, true);
    for (const d of town.doors) {
      const k = this.cell(d.x, d.z);
      const l = this.doorGrid.get(k);
      if (l) l.push(d);
      else this.doorGrid.set(k, [d]);
    }
    const items = buildItems();
    const r = rng(4242);
    for (const b of f.buildings) this.dress(b, items, r);

    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyGlow(this.mat, glowU, hf.half, { scale: 1.1 });
    const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const add = (set: Chunked, mat: THREE.Material, name: string, range: number) => {
      for (const [k, b] of set.map) {
        if (b.empty) continue;
        const mesh = new THREE.Mesh(b.geometry(), mat);
        mesh.name = name;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        const [cx, cz] = set.centre(k);
        this.chunks.push({ mesh, cx, cz, range });
      }
    };
    add(this.near, this.mat, "yards-near", NEAR_RANGE);
    add(this.far, this.mat, "yards-far", FAR_RANGE);
    add(this.glowB, glowMat, "yards-lights", GLOW_RANGE);
    // (flags) pennants flutter in the wind (render/flagCloth.ts)
    this.clothMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyGlow(this.clothMat, glowU, hf.half, { scale: 1.1 });
    applyFlagCloth(this.clothMat, "world", { L: PENNANT_L });
    const clothDepth = flagDepthMaterial("world", { L: PENNANT_L });
    {
      // (flagfix) simulated near copies: white with the blue stripe as a texture, same night glow
      const simMat = new THREE.MeshLambertMaterial({ map: pennantTexture() });
      applyGlow(simMat, glowU, hf.half, { scale: 1.1 });
      setFlagSimMaterial("pennant", simMat, this.clothMat);
    }
    add(this.clothB, this.clothMat, "yards-flags", FAR_RANGE);
    for (const c of this.chunks) if (c.mesh.name === "yards-flags") hookFlagMesh(c.mesh, clothDepth);
    let tris = 0;
    for (const c of this.chunks) tris += (c.mesh.geometry.index?.count ?? 0) / 3;
    this.counts.triangles = Math.round(tris);
    console.info("[world] yards", Math.round(performance.now() - t0), "ms", this.counts);
  }

  private cell(x: number, z: number): number {
    return Math.floor(z / 16) * 100003 + Math.floor(x / 16);
  }

  /** Is (x, z) (radius rr) in front of any door (the path to it must stay clear)? */
  private blocksDoor(x: number, z: number, rr: number): boolean {
    const cx = Math.floor(x / 16),
      cz = Math.floor(z / 16);
    for (let j = cz - 1; j <= cz + 1; j++)
      for (let i = cx - 1; i <= cx + 1; i++) {
        const l = this.doorGrid.get(j * 100003 + i);
        if (!l) continue;
        for (const d of l) {
          const rx = x - d.x,
            rz = z - d.z;
          const fwd = rx * d.nx + rz * d.nz;
          const side = Math.abs(rx * -d.nz + rz * d.nx);
          const far = d.venue ? 6 : 3.5,
            wide = d.venue ? 3 : 1.6;
          if (fwd > -0.8 - rr && fwd < far + rr && side < wide + rr) return true;
          if (fwd > -0.8 && fwd < 7 && side < 0.9 + rr) return true; // the path on towards the street
        }
      }
    return false;
  }

  private flatEnough(x: number, z: number, r: number): boolean {
    const h = this.hf;
    const dx = Math.abs(h.heightAt(x + r, z) - h.heightAt(x - r, z));
    const dz = Math.abs(h.heightAt(x, z + r) - h.heightAt(x, z - r));
    return Math.max(dx, dz) < 0.3 * 2 * r + 0.15;
  }

  private groundOk(x: number, z: number, r: number, wallMargin: number, roadMargin: number): boolean {
    if (Math.abs(x) > this.hf.half - 10 || Math.abs(z) > this.hf.half - 10) return false;
    if (this.occ.hit(x, z, r)) return false;
    if (this.q.nearBuilding(x, z, wallMargin)) return false;
    const rd = this.q.nearestRoad(x, z);
    if (rd && rd.edge < roadMargin) return false;
    if (this.q.isOnRoad(x, z)) return false;
    if (this.q.pisteAt(x, z)) return false;
    if (this.q.obstacleNear(x, z, r * 0.8)) return false;
    return true;
  }

  private dress(b: BuildingData, items: Items, r: () => number): void {
    let pts = b.points;
    if (pts.length < 3) return;
    if (signedArea(pts) > 0) pts = pts.slice().reverse();
    const area = Math.abs(signedArea(pts));
    if (area < 12) return;
    const kind: BuildingKind = TABLE[b.kind] ? b.kind : "other";
    const fr = footprintRange(pts, this.hf);
    const ground = Math.min(fr.high, fr.low + 2.5) + 0.45; // (sloped ground) same floor as town.ts
    const height = Math.max(2.6, b.height || b.levels * 3 || 3);
    // edges with outward normals, and the door side (if any)
    const edges: { ax: number; az: number; ux: number; uz: number; nx: number; nz: number; len: number }[] = [];
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx0, bz0] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx0 - ax, bz0 - az);
      if (len < 1.5) continue;
      const ux = (bx0 - ax) / len,
        uz = (bz0 - az) / len;
      edges.push({ ax, az, ux, uz, nx: -uz, nz: ux, len });
      total += len;
    }
    if (!edges.length) return;
    let dnx = 0,
      dnz = 0;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length,
      cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    let doorAt: DoorInfo | null = null,
      doorD = Infinity;
    const l = this.doorGrid;
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) {
        const list = l.get((Math.floor(cz / 16) + j) * 100003 + Math.floor(cx / 16) + i);
        if (list)
          for (const d of list) {
            const dd = Math.hypot(d.x - cx, d.z - cz);
            if (dd < doorD && outlineDist(d.x, d.z, pts) < 0.9) {
              doorD = dd;
              doorAt = d;
            }
          }
      }
    if (doorAt) {
      dnx = doorAt.nx;
      dnz = doorAt.nz;
    }

    const pickEdge = (minLen: number, back: boolean) => {
      for (let tries = 0; tries < 4; tries++) {
        let t = r() * total;
        for (const e of edges) {
          if ((t -= e.len) > 0) continue;
          if (e.len < minLen) break;
          if (back && doorAt && e.nx * dnx + e.nz * dnz > 0.6) break;
          return e;
        }
      }
      return null;
    };

    for (const [key, p, max] of TABLE[kind]) {
      const item = items[key];
      for (let n = 0; n < max; n++) {
        if (r() >= p) continue;
        const pi = Math.floor(r() * item.protos.length);
        const proto = item.protos[pi];
        const paint = item.paints ? this.col.set(item.paints[Math.floor(r() * item.paints.length)]).clone() : null;
        let gi = item.glow ? Math.floor(r() * item.glow.length) : 0;
        if (item.glowMatch) gi = pi;
        if (item.glowOnly !== undefined && pi !== item.glowOnly) gi = -1;
        const jitter = r();
        if (item.mode === "door") {
          if (!doorAt || (doorAt.venue && kind !== "hotel")) continue;
          const d = doorAt;
          const tx = -d.nz,
            tz = d.nx;
          const out = 2.3 + jitter * 0.8;
          let ok = false;
          for (const s of [-1.5, 1.5]) {
            const x = d.x + tx * s * (d.venue ? 1.6 : 1) + d.nx * out,
              z = d.z + tz * s * (d.venue ? 1.6 : 1) + d.nz * out;
            if (this.q.nearBuilding(x, z, 0.4) || this.q.isOnRoad(x, z) || this.occ.hit(x, z, 0.2)) continue;
            this.put(item, proto, x, z, jitter * 6, paint, gi);
            ok = true;
          }
          if (ok) this.count(item.name, 2);
          continue;
        }
        if (item.mode === "road") {
          if (!doorAt) continue;
          const d = doorAt;
          const tx = -d.nz,
            tz = d.nx;
          const side = jitter < 0.5 ? -1 : 1;
          for (let k = 3; k < 26; k += 0.75) {
            const x = d.x + d.nx * k + tx * side * (1.6 + item.r),
              z = d.z + d.nz * k + tz * side * (1.6 + item.r);
            const rd = this.q.nearestRoad(x, z);
            if (!rd || rd.edge > 2.2) continue;
            if (rd.edge < 0.6 || this.q.nearBuilding(x, z, 1) || this.occ.hit(x, z, item.r) || this.q.obstacleNear(x, z, item.r)) break;
            this.put(item, proto, x, z, Math.atan2(-d.nx, -d.nz), paint, gi);
            this.q.addCircle(x, z, 0.12);
            yardPosts(item.name, proto, x, z, Math.atan2(-d.nx, -d.nz)); // (solid2) a rack's two end posts
            this.count(item.name);
            break;
          }
          continue;
        }
        for (let attempt = 0; attempt < 7; attempt++) {
          const wallish = item.mode === "wall" || item.mode === "onwall";
          const e = pickEdge(wallish ? item.r * 2 + 0.8 : 1.5, item.mode === "back");
          if (!e) continue;
          const yawOut = Math.atan2(e.nx, e.nz);
          if (wallish) {
            const s = item.r + 0.3 + r() * (e.len - 2 * item.r - 0.6);
            const dd = item.mode === "wall" ? (item.d ?? 0.5) / 2 + 0.3 : 0;
            const x = e.ax + e.ux * s + e.nx * dd,
              z = e.az + e.uz * s + e.nz * dd;
            if (this.blocksDoor(x, z, item.r)) continue;
            if (item.mode === "wall") {
              // own wall is dd away: anything nearer (another wall / building) rejects the spot
              const ok = [-item.r, 0, item.r].every((o) => {
                const px = x + e.ux * o,
                  pz = z + e.uz * o;
                return !this.q.nearBuilding(px, pz, dd - 0.12) && !this.occ.hit(px, pz, 0.35) && !this.q.isOnRoad(px, pz);
              });
              if (!ok || this.q.pisteAt(x, z)) continue;
              const rd = this.q.nearestRoad(x, z);
              if (rd && rd.edge < 0.8) continue;
              this.put(item, proto, x, z, yawOut, paint, gi);
              if (Array.isArray(item.solid)) this.q.addBox(x, z, item.solid[0], item.solid[1], yawOut, item.ch); // (climb) ch
              yardSeats(item.name, x, z, this.hf.heightAt(x, z), yawOut); // (sit)
              this.occ.add(x, z, item.r * 0.8);
            } else {
              const y = item.d! > 0 ? this.hf.heightAt(x, z) + item.d! : ground + Math.min(height - 0.7, 2.6 + jitter * 3);
              if (y < this.hf.heightAt(x, z) + 1.2) continue;
              this.put(item, proto, x + e.nx * 0.01, z + e.nz * 0.01, yawOut, paint, gi, y);
            }
            this.count(item.name);
            break;
          }
          const s = r() * e.len;
          const out = item.r + 1.0 + r() * SPREAD[kind];
          const x = e.ax + e.ux * s + e.nx * out,
            z = e.az + e.uz * s + e.nz * out;
          if (!this.groundOk(x, z, item.r, item.r + 0.6, item.r + 0.9)) continue;
          if (this.blocksDoor(x, z, item.r)) continue;
          if (!this.flatEnough(x, z, Math.max(0.5, item.r))) continue;
          const yaw = item.align ? yawOut + Math.round(jitter * 3) * (Math.PI / 2) + (r() - 0.5) * 0.15 : jitter * Math.PI * 2;
          this.put(item, proto, x, z, yaw, paint, gi);
          if (typeof item.solid === "number")
            this.q.addCircle(x, z, item.solid, item.ch); // (climb) ch
          else if (item.solid) this.q.addBox(x, z, item.solid[0], item.solid[1], yaw, item.ch);
          yardSeats(item.name, x, z, this.hf.heightAt(x, z), yaw); // (sit)
          yardPosts(item.name, proto, x, z, yaw); // (solid2)
          this.occ.add(x, z, item.r);
          this.avoid.push(x, z, item.r + 0.8);
          this.count(item.name);
          break;
        }
      }
    }
  }

  private put(item: Item, p: Proto, x: number, z: number, yaw: number, paint: THREE.Color | null, gi: number, y?: number): void {
    const gy = y ?? this.hf.heightAt(x, z);
    const b = (item.far ? this.far : this.near).at(x, z);
    b.add(p, place(x, gy, z, yaw, 1, 1, 1, this.m), null, paint);
    placedYard(item.name, x, gy, z, yaw, item.protos.indexOf(p)); // (things) where it went: src/world/placed.ts
    if (item.glow && gi >= 0) {
      this.glowB.at(x, z).add(item.glow[gi], this.m);
      if (item.light) this.glow.add(x, z, item.light[0], item.light[1]);
    }
    if (item.cloth)
      this.clothB.at(x, z).add(item.cloth.proto, place(x, gy + item.cloth.y, z, yaw, 1, 1, 1, this.m), null, null, [x, gy + item.cloth.y, z, yaw]);
    // (flagfix) simulated as cloth when close (render/flagSim.ts): pennant on the 9 m yard pole (flagpoleProto)
    if (item.cloth)
      registerPoleFlag({ kind: "pennant", x, y: gy + item.cloth.y, z, yaw, L: PENNANT_L, H: 0.42, u0: 0.05, poleR: 0.045, top: gy + 9.05, base: gy });
  }

  private count(name: string, n = 1): void {
    this.counts[name] = (this.counts[name] ?? 0) + n;
  }

  setNight(n: number): void {
    this.mat.color.setScalar(1 + 0.25 * n);
    this.clothMat.color.setScalar(1 + 0.25 * n);
  }

  update(camera: THREE.Camera): void {
    const p = camera.position;
    const k = yardRange.scale;
    for (const c of this.chunks) c.mesh.visible = Math.hypot(c.cx - p.x, c.cz - p.z) < c.range * k;
  }
}

function outlineDist(x: number, z: number, pts: [number, number][]): number {
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[j][0],
      az = pts[j][1],
      dx = pts[i][0] - ax,
      dz = pts[i][1] - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/** (yards) prototype factories shared with the open-area dressing (src/world/openYards/dress.ts) */
export const yardProtoKit = {
  woodpile: woodpileProto,
  picnic: picnicProto,
  swing: swingProto,
  snowFort: snowFortProto,
  kota: kotaProto,
  hideBench: hideBenchProto,
  pulkka: pulkkaProto,
  spruce: spruceProto,
  spruceLights: spruceLightsProto,
  snowman: snowmanProto,
  wasteShelter: wasteShelterProto,
  bikeShelter: bikeShelterProto,
  snowLantern: snowLanternProto,
  snowLanternGlow: snowLanternGlowProto,
  buriedBike: buriedBikeProto,
  grill: grillProto,
  shovelPile: shovelPileProto,
  ahkio: ahkioProto,
};
