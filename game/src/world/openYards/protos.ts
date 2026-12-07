// (yards) New low-poly prototypes for the open-area dressing (front = +z, x along the long side). Same style as
// props.ts / yards.ts: flat vertex colours, snow caps on everything, merged into the props' chunk meshes.
import * as THREE from "three";
import { C, Proto, box, cyl, deform, rod, sphere, type Part } from "../mesh";
import { rng } from "../util";

const SNOW = C("#eef3fa");
const SNOW2 = C("#dde5ef");
const WOOD = C("#6b4a30");
const WOOD_D = C("#3f2c1e");
const WOOD_L = C("#9a7650");
const HIDE = C("#9a8670");
const HIDE_L = C("#d8cfc0");
const METAL = C("#5e6a74");
const DARK = C("#1d1f22");
const ICE = C("#cfe6f3");
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const pt = (geo: THREE.BufferGeometry, color: THREE.Color): Part => ({ geo, color });
/** Plain box with optional rotation about its own centre and segments (for lumpy snow). */
function bx(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg?: number[]): THREE.BufferGeometry {
  const g = seg ? new THREE.BoxGeometry(w, h, d, seg[0], seg[1], seg[2]) : new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
}
const lumpy = (g: THREE.BufferGeometry, s: number, k = 0.05) => deform(g, (v) => v.multiplyScalar(1 + k * Math.sin(v.x * 7 + s) * Math.sin(v.z * 6 + s * 2)));

/** Stump stool with a reindeer hide on top (seat 0.45 m). */
export function hideStoolProto(seed: number): Proto {
  const r = rng(seed);
  const hide = r() < 0.5 ? HIDE : HIDE_L;
  return new Proto([
    pt(cyl(0.2, 0.23, 0.42, 7, 0, 0.21, 0), WOOD),
    pt(
      deform(cyl(0.3, 0.27, 0.06, 7, 0, 0.44, 0), (v) => (v.y -= Math.max(0, Math.hypot(v.x, v.z) - 0.2) * 0.6)),
      hide,
    ),
    pt(lumpy(cyl(0.16, 0.2, 0.05, 6, 0.04, 0.49, -0.03), seed), SNOW),
  ]);
}

/** Barrel standing table with a snow cap (1.05 m). */
export function barrelTableProto(): Proto {
  return new Proto([
    pt(cyl(0.3, 0.34, 0.95, 9, 0, 0.475, 0), C("#6a4426")),
    pt(cyl(0.345, 0.345, 0.05, 9, 0, 0.25, 0), DARK),
    pt(cyl(0.345, 0.345, 0.05, 9, 0, 0.75, 0), DARK),
    pt(cyl(0.42, 0.42, 0.05, 10, 0, 0.99, 0), WOOD_L),
    pt(lumpy(cyl(0.36, 0.4, 0.07, 10, 0, 1.04, 0), 3), SNOW),
  ]);
}

/** Split firewood stack on two rails (2 x 1.1 m), front = log ends. */
export function logStackProto(seed: number): Proto {
  const r = rng(seed);
  const p: Part[] = [pt(box(2.0, 1.0, 0.45, 0, 0.55, 0), C("#5b4129"))];
  const ends = [C("#c9a06a"), C("#b88c58"), C("#d6b17e")];
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 5; col++) {
      const x = -0.8 + col * 0.4 + (row % 2) * 0.1;
      p.push(pt(new THREE.CircleGeometry(0.15 + r() * 0.03, 5).rotateZ(r() * 6).translate(x, 0.2 + row * 0.33, 0.23), ends[Math.floor(r() * 3)]));
    }
  for (const x of [-0.95, 0.95]) p.push(pt(box(0.1, 1.1, 0.1, x, 0.55, 0.2), WOOD_D), pt(box(0.1, 1.1, 0.1, x, 0.55, -0.2), WOOD_D));
  p.push(pt(lumpy(bx(2.1, 0.2, 0.6, 0, 1.12, 0, 0, 0, 0, [4, 1, 1]), seed), SNOW));
  return new Proto(p);
}

/** Wooden light-string post (3.1 m) with a snow cap; the bulbs are the props' Christmas-light points. */
export function lightPostProto(): Proto {
  return new Proto([
    pt(cyl(0.07, 0.09, 3.1, 6, 0, 1.55, 0), WOOD_D),
    pt(box(0.5, 0.06, 0.06, 0, 3.0, 0), WOOD_D),
    pt(cyl(0.1, 0.11, 0.08, 6, 0, 3.14, 0), SNOW),
    pt(
      deform(sphere(0.45, 7, 3), (v) => v.set(v.x, Math.max(v.y, 0) * 0.5, v.z)),
      SNOW2,
    ),
  ]);
}

/** Outdoor wood-fired hot tub (r 1.05, rim 0.95 m) with a step and a lid leaning on it; front (+z) = step side. */
export function hotTubProto(): Proto {
  const p: Part[] = [];
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    p.push(
      pt(
        box(0.42, 0.95, 0.07)
          .rotateY(a)
          .translate(Math.sin(a) * 1.02, 0.475, Math.cos(a) * 1.02),
        i % 2 ? WOOD : C("#7a5636"),
      ),
    );
  }
  for (const y of [0.2, 0.75]) p.push(pt(new THREE.TorusGeometry(1.07, 0.025, 3, 16).rotateX(Math.PI / 2).translate(0, y, 0), DARK));
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 3 + (i / 3) * Math.PI * 2;
    p.push(
      pt(
        box(0.52, 0.08, 0.42)
          .rotateY(a)
          .translate(Math.sin(a) * 0.62, 0.51, Math.cos(a) * 0.62),
        WOOD_D,
      ),
    );
  }
  p.push(pt(cyl(1.0, 1.0, 0.04, 16, 0, 0.82, 0), C("#2e6f7a"))); // water (bright teal so it reads at night too)
  p.push(pt(cyl(0.13, 0.13, 1.6, 6, 0.72, 1.3, -0.72), DARK)); // stove pipe
  p.push(pt(cyl(0.16, 0.16, 0.06, 6, 0.72, 2.12, -0.72), SNOW));
  p.push(pt(box(0.9, 0.3, 0.5, 0, 0.15, 1.35), WOOD_L)); // step
  p.push(pt(lumpy(bx(0.95, 0.1, 0.5, 0, 0.33, 1.35, 0, 0, 0, [2, 1, 1]), 2), SNOW));
  p.push(pt(bx(1.7, 0.08, 1.3, -1.55, 0.62, 0.0, 0, 0, 1.15), WOOD_D)); // lid leaning on the side
  p.push(
    pt(
      deform(sphere(1.6, 10, 3), (v) => v.set(v.x, Math.max(v.y, 0) * 0.14, v.z)),
      SNOW2,
    ),
  ); // trodden snow ring
  return new Proto(p);
}

/** Kids' slide: ladder, platform, chute (3.2 m long, along +z), all snow-capped. Paint = the chute colour. */
export function slideProto(paint: THREE.Color): Proto {
  const p: Part[] = [];
  for (const x of [-0.3, 0.3]) {
    p.push(pt(rod(V(x, 0, -1.25), V(x, 1.5, -0.85), 0.03, 4), METAL));
    p.push(pt(rod(V(x, 0, -0.55), V(x, 1.5, -0.55), 0.035, 4), METAL));
  }
  for (let i = 1; i < 5; i++) p.push(pt(box(0.6, 0.03, 0.06, 0, i * 0.3, -1.25 + i * 0.08), METAL));
  p.push(pt(box(0.7, 0.05, 0.5, 0, 1.5, -0.7), WOOD));
  p.push(pt(box(0.74, 0.1, 0.52, 0, 1.57, -0.7), SNOW));
  const a = Math.atan2(1.3, 2.2);
  const chute = box(0.55, 0.05, 2.55).rotateX(a).translate(0, 0.85, 0.65);
  p.push(pt(chute, paint));
  for (const x of [-0.29, 0.29]) p.push(pt(box(0.04, 0.15, 2.55).rotateX(a).translate(x, 0.92, 0.65), paint));
  p.push(pt(box(0.5, 0.08, 2.4).rotateX(a).translate(0, 0.93, 0.65), SNOW));
  p.push(pt(deform(sphere(0.8, 7, 3), (v) => v.set(v.x, Math.max(v.y, 0) * 0.35, v.z * 1.2)).translate(0, 0, 1.9), SNOW2));
  return new Proto(p);
}

/** Small outdoor rink: flat ice sheet (w x d) inside 0.55 m boards with a gate gap on the +z side (gap at x 0). */
export function rinkProto(w: number, d: number, gate: number): Proto {
  const p: Part[] = [pt(box(w, 0.06, d, 0, 0.03, 0), ICE)];
  const hb = 0.55,
    t = 0.1;
  const BOARD = C("#f4f6f8"),
    CAP = C("#c8282e");
  const side = (len: number, x: number, z: number, ry: number) => {
    p.push(
      pt(
        box(len, hb, t)
          .rotateY(ry)
          .translate(x, hb / 2, z),
        BOARD,
      ),
    );
    p.push(
      pt(
        box(len + 0.02, 0.06, t + 0.04)
          .rotateY(ry)
          .translate(x, hb + 0.03, z),
        CAP,
      ),
    );
    p.push(
      pt(
        lumpy(
          bx(len, 0.18, 0.7, 0, 0.09, 0, 0, 0, 0, [Math.max(2, Math.round(len / 2)), 1, 1])
            .rotateY(ry)
            .translate(x + (ry ? Math.sign(x) * 0.42 : 0), 0, z + (ry ? 0 : Math.sign(z) * 0.42)),
          5,
          0.12,
        ),
        SNOW,
      ),
    ); // ploughed snow outside the boards
  };
  side(w, 0, -d / 2, 0);
  const seg = (w - gate) / 2;
  side(seg, -(gate / 2 + seg / 2), d / 2, 0);
  side(seg, gate / 2 + seg / 2, d / 2, 0);
  side(d, -w / 2, 0, Math.PI / 2);
  side(d, w / 2, 0, Math.PI / 2);
  // painted centre line and circle under the ice
  p.push(pt(box(0.12, 0.065, d - 0.4, 0, 0.032, 0), C("#d84a4a")));
  p.push(pt(new THREE.RingGeometry(1.4, 1.52, 16).rotateX(-Math.PI / 2).translate(0, 0.066, 0), C("#3a6fd0")));
  return new Proto(p);
}
/** World-space footprint pieces of rinkProto's boards in its frame: [lx, lz, hw, hd] each. */
export function rinkBoards(w: number, d: number, gate: number): [number, number, number, number][] {
  const seg = (w - gate) / 2;
  return [
    [0, -d / 2, w / 2, 0.08],
    [-(gate / 2 + seg / 2), d / 2, seg / 2, 0.08],
    [gate / 2 + seg / 2, d / 2, seg / 2, 0.08],
    [-w / 2, 0, 0.08, d / 2],
    [w / 2, 0, 0.08, d / 2],
  ];
}

/** Notice board on two posts with a snow-capped roof (village info board, no text). */
export function noticeBoardProto(): Proto {
  const p: Part[] = [];
  for (const x of [-0.75, 0.75]) p.push(pt(box(0.1, 2.1, 0.1, x, 1.05, 0), WOOD_D));
  p.push(pt(box(1.5, 1.0, 0.06, 0, 1.4, 0.03), C("#7a5a3a")));
  const cols = [C("#f2f0e6"), C("#ffd860"), C("#9ad0ff"), C("#ff9a9a")];
  for (let i = 0; i < 5; i++) p.push(pt(box(0.32, 0.38, 0.01, -0.5 + (i % 3) * 0.45 + (i > 2 ? 0.22 : 0), 1.62 - Math.floor(i / 3) * 0.45, 0.07), cols[i % 4]));
  p.push(pt(bx(1.8, 0.06, 0.55, 0, 2.08, 0.05, 0.12), WOOD_D));
  p.push(pt(lumpy(bx(1.82, 0.14, 0.55, 0, 2.17, 0.05, 0.12, 0, 0, [3, 1, 1]), 7), SNOW));
  return new Proto(p);
}

/** Half-built snow wall: a short row of packed blocks, one being carried in a toboggan. */
export function snowWallProto(seed: number): Proto {
  const r = rng(seed);
  const p: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const h = i < 3 ? 0.7 : 0.35;
    p.push(pt(lumpy(bx(0.65, h, 0.45, -1.3 + i * 0.66, h / 2, (r() - 0.5) * 0.1, 0, (r() - 0.5) * 0.15, 0, [2, 2, 1]), i + seed, 0.06), SNOW));
  }
  p.push(pt(lumpy(bx(0.5, 0.35, 0.4, -1.0, 0.88, 0, 0, 0.2, 0, [2, 1, 1]), 9), SNOW2));
  return new Proto(p);
}

// ---------------------------------------------------------------- (yards2) cabin-yard and plaza pieces

/** Closed market hut / kiosk (2.4 x 2.0 m, 2.7 m): shutter down over the counter (+z), sign board above it. */
export function kioskProto(seed: number): Proto {
  const r = rng(seed);
  const wall = [C("#8b2b22"), C("#2f5a3a"), C("#6b4a30"), C("#24456e")][Math.floor(r() * 4)];
  const p: Part[] = [
    pt(box(2.4, 2.15, 2.0, 0, 1.075, 0), wall),
    pt(box(2.5, 0.12, 2.1, 0, 0.06, 0), WOOD_D),
    pt(box(2.1, 0.08, 0.35, 0, 0.98, 1.12), WOOD_L), // counter ledge
  ];
  // roller shutter: thin grey slats over the hatch
  for (let i = 0; i < 7; i++) p.push(pt(box(1.9, 0.12, 0.04, 0, 1.12 + i * 0.13, 1.02), i % 2 ? C("#9aa3ab") : C("#8a939b")));
  p.push(pt(box(2.0, 0.12, 0.12, 0, 2.06, 1.04), METAL));
  // pitched roof with eaves + snow
  for (const s of [-1, 1]) {
    p.push(pt(bx(1.45, 0.07, 2.4, s * 0.62, 2.45, 0, 0, 0, -s * 0.5), WOOD_D));
    p.push(pt(lumpy(bx(1.42, 0.16, 2.36, s * 0.64, 2.55, 0, 0, 0, -s * 0.5, [3, 1, 3]), seed + s, 0.04), SNOW));
  }
  p.push(pt(box(2.3, 0.6, 0.06, 0, 2.3, 1.02), wall)); // gable / sign backing
  p.push(pt(lumpy(bx(2.8, 0.3, 0.9, 0, 0.12, 1.5, 0, 0, 0, [3, 1, 2]), seed, 0.08), SNOW2)); // drift at the front
  return new Proto(p);
}

/** Car under a fitted tarp, snowed in (1.9 x 4.3 m, 1.5 m), front = +z. */
export function tarpCarProto(seed: number): Proto {
  const r = rng(seed);
  const tarp = [C("#3a5f8a"), C("#5b6168"), C("#4a5a3a"), C("#7a7f86")][Math.floor(r() * 4)];
  const body = deform(new THREE.BoxGeometry(1.85, 0.8, 4.3, 3, 2, 6).translate(0, 0.75, 0), (v) => {
    const f = Math.abs(v.z) / 2.15;
    if (v.y > 0.9) {
      v.x *= 1 - (0.18 * (v.y - 0.9)) / 0.25;
      v.y += 0.45 * Math.max(0, 1 - Math.max(0, f - 0.25) * 2.2);
    }
    v.y -= 0.12 * f * f;
  });
  const p: Part[] = [pt(body, tarp)];
  for (const x of [-0.8, 0.8]) for (const z of [-1.35, 1.35]) p.push(pt(cyl(0.32, 0.32, 0.18, 8, x, 0.32, z).rotateZ(0), DARK));
  p.push(pt(rod(V(-0.95, 0.5, -1.0), V(0.95, 0.5, -1.0), 0.015, 3), C("#d8c070")), pt(rod(V(-0.95, 0.5, 1.0), V(0.95, 0.5, 1.0), 0.015, 3), C("#d8c070")));
  p.push(pt(lumpy(deform(sphere(1.0, 9, 4), (v) => v.set(v.x * 0.85, Math.max(v.y, 0) * 0.32, v.z * 1.6)).translate(0, 1.5, -0.1), seed, 0.08), SNOW));
  p.push(pt(lumpy(bx(2.4, 0.45, 1.0, 0.1, 0.18, 1.9, 0, 0.2, 0, [3, 1, 2]), seed + 1, 0.1), SNOW2)); // drift against the bumper
  return new Proto(p);
}

/** Rotary clothes dryer with frozen laundry (r 1.4, 1.9 m). */
export function dryerProto(seed: number): Proto {
  const r = rng(seed);
  const p: Part[] = [pt(cyl(0.035, 0.035, 1.9, 5, 0, 0.95, 0), METAL)];
  const arm = (a: number, d: number) => V(Math.sin(a) * d, 1.78 - d * 0.08, Math.cos(a) * d);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    p.push(pt(rod(V(0, 1.82, 0), arm(a, 1.4), 0.018, 3), METAL));
  }
  for (const d of [0.6, 1.0, 1.35])
    for (let i = 0; i < 4; i++) p.push(pt(rod(arm((i / 4) * Math.PI * 2 + 0.4, d), arm(((i + 1) / 4) * Math.PI * 2 + 0.4, d), 0.006, 3), C("#e8e8e0")));
  const cols = [C("#c8d6e6"), C("#e6c8c8"), C("#f0ecd8"), C("#a8c0d8"), C("#d8b070"), C("#88a0c8")];
  for (let i = 0; i < 7; i++) {
    const side = Math.floor(r() * 4),
      d = [0.6, 1.0, 1.35][Math.floor(r() * 3)],
      t = 0.2 + r() * 0.6;
    const a0 = (side / 4) * Math.PI * 2 + 0.4,
      a1 = ((side + 1) / 4) * Math.PI * 2 + 0.4;
    const A = arm(a0, d),
      B = arm(a1, d),
      P = A.clone().lerp(B, t);
    const yaw = Math.atan2(B.x - A.x, B.z - A.z) + Math.PI / 2;
    const w = 0.3 + r() * 0.35,
      h = 0.35 + r() * 0.4;
    p.push(pt(bx(w, h, 0.03, P.x, P.y - h / 2, P.z, 0, yaw, (r() - 0.5) * 0.15), cols[Math.floor(r() * cols.length)]));
    p.push(pt(bx(w, 0.03, 0.05, P.x, P.y + 0.01, P.z, 0, yaw), SNOW)); // frost on the top edge
  }
  p.push(
    pt(
      deform(sphere(0.5, 7, 3), (v) => v.set(v.x, Math.max(v.y, 0) * 0.3, v.z)),
      SNOW2,
    ),
  );
  return new Proto(p);
}

/** Snow shovel stuck in the snow, handle up. */
export function shovelProto(seed: number): Proto {
  const col = [C("#d12a2a"), C("#1f5fd1"), C("#2a2a2a"), C("#f2c200")][seed % 4];
  return new Proto([
    pt(bx(0.5, 0.42, 0.04, 0, 0.32, 0, -0.25), col),
    pt(rod(V(0, 0.5, -0.06), V(0, 1.45, -0.35), 0.022, 4), WOOD_L),
    pt(bx(0.26, 0.04, 0.04, 0, 1.47, -0.36), DARK),
  ]);
}

/** Kids' igloo (r 1.35, 1.3 m) with an entrance tunnel along +z. */
export function iglooProto(seed: number): Proto {
  const dome = deform(new THREE.SphereGeometry(1.35, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), (v) => {
    const ring = Math.floor((v.y / 1.35) * 5);
    v.multiplyScalar(1 + 0.025 * Math.sin(Math.atan2(v.x, v.z) * 6 + ring * 1.7 + seed));
  });
  const tunnel = new THREE.CylinderGeometry(0.55, 0.55, 1.0, 8, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 0, 1.4);
  const p: Part[] = [pt(dome, SNOW), pt(tunnel, SNOW2)];
  for (const y of [0.35, 0.7, 1.0])
    p.push(pt(new THREE.TorusGeometry(Math.sqrt(1.36 * 1.36 - y * y), 0.018, 3, 14).rotateX(Math.PI / 2).translate(0, y, 0), SNOW2));
  p.push(pt(new THREE.CircleGeometry(0.42, 8, 0, Math.PI).translate(0, 0.01, 1.905), C("#2a3442")));
  return new Proto(p);
}

/** Bird feeder on a post, a couple of bullfinches on the perch. */
export function feederProto(seed: number): Proto {
  const r = rng(seed);
  const p: Part[] = [
    pt(box(0.08, 1.55, 0.08, 0, 0.775, 0), WOOD_D),
    pt(box(0.5, 0.05, 0.4, 0, 1.56, 0), WOOD_L),
    pt(box(0.32, 0.22, 0.26, 0, 1.7, 0), C("#c9a06a")),
    pt(bx(0.36, 0.04, 0.5, -0.15, 1.88, 0, 0, 0, 0.6), C("#8b2b22")),
    pt(bx(0.36, 0.04, 0.5, 0.15, 1.88, 0, 0, 0, -0.6), C("#8b2b22")),
    pt(lumpy(bx(0.5, 0.08, 0.52, 0, 1.98, 0, 0, 0, 0, [2, 1, 2]), seed), SNOW),
    pt(rod(V(-0.3, 1.6, 0.22), V(0.3, 1.6, 0.22), 0.012, 3), WOOD_D),
  ];
  for (let i = 0; i < 2; i++) {
    const x = -0.15 + i * 0.25 + (r() - 0.5) * 0.06;
    p.push(pt(sphere(0.055, 6, 4, x, 1.66, 0.22), C("#e0503a")), pt(sphere(0.04, 5, 3, x, 1.73, 0.24), C("#2a2a2a")));
  }
  return new Proto(p);
}

/** Sauna-side kit: a wooden bucket with a ladle and a body-shaped hollow in the snow (the heap is a snow pile). */
export function saunaKitProto(): Proto {
  return new Proto([
    pt(cyl(0.2, 0.16, 0.3, 9, 0, 0.15, 0), C("#a8784a")),
    pt(new THREE.TorusGeometry(0.185, 0.012, 3, 10).rotateX(Math.PI / 2).translate(0, 0.08, 0), DARK),
    pt(new THREE.TorusGeometry(0.2, 0.012, 3, 10).rotateX(Math.PI / 2).translate(0, 0.24, 0), DARK),
    pt(cyl(0.18, 0.18, 0.02, 9, 0, 0.27, 0), C("#9fc4d6")),
    pt(rod(V(0.05, 0.28, 0), V(0.42, 0.55, 0.05), 0.012, 3), WOOD_L),
    pt(cyl(0.05, 0.04, 0.05, 6, 0.02, 0.27, 0), WOOD_L),
    pt(deform(sphere(0.5, 8, 3), (v) => v.set(v.x * 0.55, -Math.max(-v.y, 0) * 0.05 + 0.015, v.z * 1.6)).translate(-0.9, 0, 0.2), C("#b8c6d6")),
  ]);
}

/** Snowmobile under a fitted cover, skis peeking out at the front (+z), 1.1 x 2.9 m. */
export function sledCoverProto(seed: number): Proto {
  const r = rng(seed);
  const cover = [C("#262a30"), C("#3a3f46"), C("#4a2a2a"), C("#22324a")][Math.floor(r() * 4)];
  const body = deform(new THREE.BoxGeometry(1.0, 0.75, 2.6, 2, 2, 5).translate(0, 0.55, -0.15), (v) => {
    const f = (v.z + 1.45) / 2.6;
    if (v.y > 0.6) v.y += 0.35 * Math.max(0, 1 - Math.abs(f - 0.55) * 3);
    if (f > 0.85) v.y -= (0.25 * (f - 0.85)) / 0.15;
    v.x *= 1 - 0.15 * Math.max(0, v.y - 0.6);
  });
  const p: Part[] = [pt(body, cover)];
  for (const x of [-0.42, 0.42]) {
    p.push(pt(box(0.12, 0.04, 0.9, x, 0.04, 1.35), DARK));
    p.push(pt(bx(0.12, 0.04, 0.22, x, 0.12, 1.85, -0.7), DARK));
  }
  p.push(pt(lumpy(deform(sphere(0.6, 8, 3), (v) => v.set(v.x * 0.9, Math.max(v.y, 0) * 0.3, v.z * 2.0)).translate(0, 0.98, -0.3), seed, 0.08), SNOW));
  return new Proto(p);
}

/** Snow sculpture on a packed plinth: a seated bear or a reindeer, carved from blocks (1.9 m). */
export function sculptureProto(seed: number): Proto {
  const p: Part[] = [pt(lumpy(bx(1.5, 0.45, 1.1, 0, 0.225, 0, 0, 0, 0, [3, 1, 2]), seed, 0.03), SNOW2)];
  const L = (g: THREE.BufferGeometry, s: number) => lumpy(g, s, 0.06);
  if (seed % 2) {
    // bear
    p.push(pt(L(deform(sphere(0.55, 9, 6), (v) => v.set(v.x, v.y * 1.15, v.z * 0.9)).translate(0, 0.95, 0), seed), SNOW));
    p.push(pt(L(sphere(0.33, 8, 5, 0, 1.68, 0.05), seed + 1), SNOW));
    p.push(pt(sphere(0.13, 6, 4, 0, 1.62, 0.32), SNOW), pt(sphere(0.04, 5, 3, 0, 1.65, 0.45), DARK));
    for (const x of [-0.22, 0.22]) p.push(pt(sphere(0.1, 6, 4, x, 1.95, 0), SNOW), pt(sphere(0.035, 5, 3, x * 0.55, 1.76, 0.3), DARK));
    for (const x of [-0.3, 0.3]) p.push(pt(L(deform(sphere(0.2, 6, 4), (v) => v.set(v.x, v.y, v.z * 1.6)).translate(x, 0.55, 0.45), seed + 3), SNOW));
  } else {
    // reindeer
    p.push(pt(L(deform(sphere(0.5, 9, 6), (v) => v.set(v.x * 0.75, v.y * 0.75, v.z * 1.35)).translate(0, 1.0, 0), seed), SNOW));
    for (const x of [-0.22, 0.22]) for (const z of [-0.4, 0.4]) p.push(pt(cyl(0.08, 0.1, 0.6, 6, x, 0.6, z), SNOW));
    p.push(pt(rod(V(0, 1.1, 0.55), V(0, 1.55, 0.8), 0.14, 6), SNOW));
    p.push(pt(L(deform(sphere(0.2, 7, 5), (v) => v.set(v.x, v.y, v.z * 1.5)).translate(0, 1.6, 0.95), seed + 2), SNOW));
    for (const s of [-1, 1]) {
      p.push(pt(rod(V(s * 0.08, 1.72, 0.85), V(s * 0.35, 2.05, 0.7), 0.03, 4), SNOW2));
      p.push(pt(rod(V(s * 0.3, 1.97, 0.73), V(s * 0.42, 2.15, 0.9), 0.025, 4), SNOW2));
      p.push(pt(rod(V(s * 0.22, 1.88, 0.77), V(s * 0.2, 2.1, 0.95), 0.025, 4), SNOW2));
    }
    p.push(pt(sphere(0.05, 5, 3, 0, 1.6, 1.25), C("#d12a2a")));
  }
  return new Proto(p);
}

/** Half-buried drift (for an abandoned pulkka / sledge). */
export function driftProto(seed: number): Proto {
  return new Proto([
    pt(
      lumpy(
        deform(sphere(0.7, 8, 3), (v) => v.set(v.x * 1.1, Math.max(v.y, 0) * 0.32, v.z * 0.8)),
        seed,
        0.1,
      ),
      SNOW,
    ),
  ]);
}

/** Low ploughed bank along a path edge (2.6 x 0.9 m, 0.35 m high), long side along x. */
export function lowBankProto(seed: number): Proto {
  return new Proto([
    pt(
      lumpy(
        deform(sphere(1, 8, 3), (v) => v.set(v.x * 1.3, Math.max(v.y, 0) * 0.35, v.z * 0.45)),
        seed,
        0.12,
      ),
      SNOW,
    ),
  ]);
}

/** Cheap snow lantern (lumilyhty, 0.95 m) for the long lantern rows; the candle glow is the yards.ts glow proto. */
export function lanternLiteProto(): Proto {
  const g = deform(new THREE.CylinderGeometry(0.14, 0.46, 0.95, 7, 2, true).translate(0, 0.47, 0), (v) => {
    const s = 1 + 0.08 * Math.sin(Math.atan2(v.x, v.z) * 3 + v.y * 9);
    v.x *= s;
    v.z *= s;
  });
  return new Proto([pt(g, SNOW), pt(sphere(0.14, 5, 3, 0, 0.98, 0), SNOW)]);
}
