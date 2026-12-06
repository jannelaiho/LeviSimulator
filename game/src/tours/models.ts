/**
 * (tours) Procedural models for the safari base: sled dog, dog sled, reindeer sleigh, cargo sled, kennel, kota,
 * snowmobile shelter, booking kiosk, trail stakes, fences, signs. Vertex-coloured, real sizes, every model faces -z
 * with its origin on the ground. No external assets.
 */
import * as THREE from "three";
import { box, C, cyl, deform, sphere, type Part } from "../world/mesh";
import { protoGeo } from "../events/props";

const WOOD = C("#7a5a3c"),
  WOOD_D = C("#55402c"),
  WOOD_L = C("#9a7a54"),
  SNOW = C("#eef3fa"),
  IRON = C("#2a2c30");
const RED = C("#7c2a22"),
  TRIM = C("#e6e2d6"),
  ROPE = C("#b8a888");
const part = (geo: THREE.BufferGeometry, color: THREE.Color): Part => ({ geo, color });
const ell = (rx: number, ry: number, rz: number, c: THREE.Color, x: number, y: number, z: number, seg = 8): Part =>
  part(deform(sphere(1, seg, Math.max(4, Math.round(seg * 0.7))), (v) => v.set(v.x * rx, v.y * ry, v.z * rz)).translate(x, y, z), c);
/** a round pole from a to b */
function pole(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, c: THREE.Color, seg = 5): Part {
  const a = new THREE.Vector3(ax, ay, az),
    b = new THREE.Vector3(bx, by, bz);
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  return part(g, c);
}

// ---------------------------------------------------------------- sled dog

/** shoulder height of the dog model (m) and where the legs hang from: [x, y, z front, z hind] */
export const DOG_LEG = { x: 0.075, y: 0.4, zf: -0.2, zh: 0.22, len: 0.4, r: 0.034 };

/**
 * Alaskan-husky type sled dog, ~58 cm at the shoulder: grey saddle, pale chest / mask / legs, pricked ears, curled
 * tail, a coloured X-back harness. Legs are separate (legGeo), so it can trot, gallop, sit and lie down.
 */
export function huskyGeo(): THREE.BufferGeometry {
  const G = C("#6f7278"),
    D = C("#3c3e44"),
    W = C("#e9e6df"),
    K = C("#141212"),
    HAR = C("#b3262b");
  const parts: Part[] = [
    ell(0.115, 0.125, 0.3, G, 0, 0.5, 0.02),
    ell(0.1, 0.1, 0.25, W, 0, 0.45, 0.0), // belly
    ell(0.1, 0.115, 0.13, W, 0, 0.47, -0.2), // chest
    ell(0.105, 0.09, 0.2, D, 0, 0.575, 0.05), // dark saddle
    ell(0.08, 0.11, 0.11, G, 0, 0.6, -0.29), // neck ruff
    ell(0.078, 0.076, 0.09, D, 0, 0.7, -0.37), // head
    ell(0.062, 0.055, 0.07, W, 0, 0.682, -0.41), // mask
    part(new THREE.ConeGeometry(0.04, 0.12, 6).rotateX(-Math.PI / 2 - 0.08).translate(0, 0.675, -0.49), W),
    ell(0.016, 0.014, 0.016, K, 0, 0.67, -0.55, 5),
    part(new THREE.TorusGeometry(0.075, 0.034, 5, 8, Math.PI * 1.35).rotateY(Math.PI / 2).translate(0, 0.63, 0.31), G), // tail over the back
    ell(0.03, 0.03, 0.03, W, 0, 0.7, 0.27, 5),
    // harness: collar, back strap, belly band
    part(new THREE.TorusGeometry(0.1, 0.014, 4, 10).rotateX(0.35).translate(0, 0.57, -0.24), HAR),
    part(box(0.03, 0.012, 0.5, 0, 0.632, 0.03), HAR),
    part(new THREE.TorusGeometry(0.125, 0.012, 4, 10).translate(0, 0.5, -0.05), HAR),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(new THREE.ConeGeometry(0.034, 0.09, 4).rotateZ(-s * 0.12).translate(s * 0.045, 0.79, -0.35), D));
    parts.push(ell(0.011, 0.011, 0.008, C("#9fc4dc"), s * 0.036, 0.715, -0.44, 4));
  }
  return protoGeo(parts);
}
/** one leg hanging from its pivot (unit: radius 1 at the top, length 1); scale (r, len, r) */
export function legGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(new THREE.CylinderGeometry(1, 0.72, 1, 5).translate(0, -0.5, 0), C("#ffffff")),
    part(new THREE.SphereGeometry(0.9, 5, 3).scale(1, 0.55, 1.4).translate(0, -1, -0.3), C("#ffffff")),
  ]);
}

// ---------------------------------------------------------------- dog sled

/** where the musher stands (runner tails) and holds on, in the sled frame */
export const SLED = { footZ: 0.95, footX: 0.25, footY: 0.07, barY: 1.02, barZ: 0.52, towZ: -1.25, len: 2.5 };

/** Basket sled: ash runners turned up at the front, slatted bed, brush bow, drive bow (handlebar), brake, a sled bag. */
export function dogSledGeo(): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.25;
    parts.push(part(box(0.045, 0.035, 2.3, x, 0.02, 0.0), WOOD_L)); // runner
    parts.push(pole(x, 0.03, -1.15, x, 0.3, -1.42, 0.022, WOOD_L)); // turned-up tip
    parts.push(part(box(0.11, 0.02, 0.42, x, 0.05, 0.95), IRON)); // foot pad
    for (const z of [-0.85, -0.3, 0.3]) parts.push(pole(x, 0.04, z, x * 0.92, 0.27, z, 0.016, WOOD)); // stanchions
    parts.push(pole(x * 0.92, 0.27, -0.95, x * 0.92, 0.27, 0.4, 0.016, WOOD)); // bed rail
    parts.push(pole(x * 0.92, 0.5, -0.8, x * 0.92, 0.62, 0.42, 0.014, WOOD)); // top rail
    parts.push(pole(x * 0.92, 0.27, -0.8, x * 0.92, 0.5, -0.8, 0.014, WOOD));
    parts.push(pole(x * 0.92, 0.04, 0.4, x * 0.8, 1.02, 0.52, 0.02, WOOD)); // drive bow upright
    parts.push(pole(x * 0.92, 0.27, -0.95, x * 0.5, 0.3, -1.4, 0.014, WOOD)); // brush bow side
  }
  parts.push(pole(-0.125, 0.3, -1.4, 0.125, 0.3, -1.4, 0.02, WOOD)); // brush bow front
  parts.push(pole(-0.22, 1.02, 0.52, 0.22, 1.02, 0.52, 0.022, WOOD)); // handlebar
  for (let i = 0; i < 6; i++) parts.push(part(box(0.44, 0.012, 0.16, 0, 0.285, -0.86 + i * 0.25), WOOD_L)); // bed slats
  parts.push(part(box(0.38, 0.02, 0.3, 0, 0.06, 0.62), IRON)); // brake / drag mat
  parts.push(
    part(
      deform(box(0.4, 0.26, 1.0, 0, 0.43, -0.3), (v) => (v.y > 0.45 ? v.set(v.x * 0.86, v.y, v.z * 0.94) : v)),
      C("#5a2326"),
    ),
  ); // sled bag
  parts.push(part(box(0.41, 0.03, 1.0, 0, 0.5, -0.3), C("#2b2f38"))); // bag strap
  return protoGeo(parts);
}

// ---------------------------------------------------------------- reindeer sleigh

/** seats in the sleigh frame: hip-joint height and z for the driver (front board) and the guest (back bench) */
export const SLEIGH = { guestY: 0.7, guestZ: 0.55, driverY: 0.72, driverZ: -0.45, deerZ: -3.0, lampX: 0.5, lampY: 0.78, lampZ: -0.95 };

/** A low wooden reindeer sleigh: turned-up runners, plank tub, a hide on the back bench, two shafts to the harness. */
export function sleighGeo(): THREE.BufferGeometry {
  const HIDE = C("#8d8478"),
    HIDE_L = C("#c9c2b4");
  const parts: Part[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.36;
    parts.push(part(box(0.05, 0.05, 2.1, x, 0.025, 0.05), WOOD_D));
    parts.push(pole(x, 0.04, -1.0, x, 0.42, -1.32, 0.03, WOOD_D));
    for (const z of [-0.6, 0.1, 0.8]) parts.push(part(box(0.05, 0.2, 0.05, x, 0.13, z), WOOD_D));
    parts.push(part(box(0.035, 0.3, 1.9, s * 0.42, 0.37, 0.08), WOOD)); // side planks
    parts.push(part(box(0.035, 0.12, 1.9, s * 0.42, 0.58, 0.08), WOOD_L));
    parts.push(pole(s * 0.4, 0.42, -0.9, s * 0.34, 0.8, -3.0, 0.022, WOOD_L)); // shafts
    parts.push(pole(s * 0.42, 0.64, -0.87, s * 0.42, 0.8, -0.95, 0.012, IRON)); // lantern hooks
  }
  parts.push(part(box(0.84, 0.035, 1.9, 0, 0.22, 0.08), WOOD)); // floor
  parts.push(part(box(0.84, 0.62, 0.04, 0, 0.53, 1.03), WOOD)); // back board
  parts.push(part(box(0.84, 0.16, 0.04, 0, 0.92, 1.06), WOOD_L));
  parts.push(part(box(0.84, 0.4, 0.04, 0, 0.42, -0.87), WOOD)); // dash
  parts.push(part(box(0.8, 0.3, 0.42, 0, 0.39, 0.66), WOOD_D)); // back bench (a box)
  parts.push(part(box(0.8, 0.34, 0.3, 0, 0.41, -0.45), WOOD_D)); // driver's box
  parts.push(
    part(
      deform(box(0.82, 0.06, 0.62, 0, 0.575, 0.66), (v) => v.set(v.x, v.y + Math.sin(v.x * 7) * 0.012, v.z)),
      HIDE,
    ),
  ); // reindeer hide
  parts.push(part(box(0.5, 0.04, 0.3, 0.08, 0.6, 0.76), HIDE_L));
  parts.push(part(box(0.78, 0.3, 0.05, 0, 0.78, 0.99), HIDE));
  return protoGeo(parts);
}

/** A lantern that hangs on the sleigh / stands on a post: the glass is a separate unlit mesh (lanternGlassGeo). */
export function lanternGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(cyl(0.05, 0.06, 0.03, 6, 0, 0.0, 0), IRON),
    part(cyl(0.02, 0.055, 0.05, 6, 0, 0.19, 0), IRON),
    part(new THREE.TorusGeometry(0.035, 0.006, 3, 8).translate(0, 0.25, 0), IRON),
  ]);
}
export function lanternGlassGeo(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(0.04, 0.045, 0.14, 6).translate(0, 0.095, 0);
}

// ---------------------------------------------------------------- cargo sled (aurora hunt)

/** seat in the cargo-sled frame and the drawbar length (sled origin to the snowmobile's hitch) */
export const REKI = { seatY: 0.5, seatZ: 0.25, hitch: 2.9 };

/** Passenger sled towed behind a snowmobile: steel runners, plywood tub with a bench, a windscreen, a drawbar. */
export function cargoSledGeo(): THREE.BufferGeometry {
  const TUB = C("#2c3440"),
    SEAT = C("#1c1d20"),
    SCREEN = C("#9fb2c0");
  const parts: Part[] = [];
  for (const s of [-1, 1]) {
    parts.push(part(box(0.06, 0.04, 2.5, s * 0.48, 0.02, 0.1), IRON));
    parts.push(pole(s * 0.48, 0.03, -1.15, s * 0.44, 0.3, -1.42, 0.025, IRON));
    for (const z of [-0.8, 0.1, 1.0]) parts.push(part(box(0.04, 0.2, 0.04, s * 0.48, 0.13, z), IRON));
    parts.push(part(box(0.04, 0.42, 2.2, s * 0.53, 0.45, 0.15), TUB));
    parts.push(pole(s * 0.4, 0.2, -1.1, 0, 0.42, -2.9, 0.022, IRON)); // drawbar (a V)
  }
  parts.push(part(box(1.06, 0.04, 2.2, 0, 0.25, 0.15), TUB));
  parts.push(part(box(1.06, 0.55, 0.04, 0, 0.52, 1.25), TUB));
  parts.push(part(box(1.06, 0.42, 0.04, 0, 0.45, -0.95), TUB));
  parts.push(part(box(1.0, 0.3, 0.03, 0, 0.8, -0.98).rotateX(0.0), SCREEN));
  parts.push(part(box(0.96, 0.12, 0.42, 0, 0.36, 0.3), SEAT)); // bench
  parts.push(part(box(0.96, 0.4, 0.1, 0, 0.6, 0.56), SEAT)); // back rest
  parts.push(part(box(0.9, 0.06, 0.5, 0, 0.3, -0.5), C("#8d8478"))); // a hide on the floor
  return protoGeo(parts);
}

// ---------------------------------------------------------------- buildings

/** Dog kennel: plank box on skids, pitched roof under snow, a round door, straw. ~0.9 x 1.1 m. */
export function kennelGeo(): THREE.BufferGeometry {
  const parts: Part[] = [
    part(box(0.9, 0.62, 1.1, 0, 0.39, 0), WOOD),
    part(box(0.96, 0.08, 1.16, 0, 0.05, 0), WOOD_D),
    part(box(1.06, 0.05, 1.26, 0, 0.74, 0).rotateZ(0.0), WOOD_D),
    part(
      deform(box(1.08, 0.2, 1.28, 0, 0.86, 0), (v) => (v.y > 0.86 ? v.set(v.x * 0.82, v.y, v.z * 0.86) : v)),
      SNOW,
    ),
    part(new THREE.CircleGeometry(0.19, 10).rotateY(Math.PI).translate(0, 0.36, -0.552), C("#17120e")),
    part(box(0.6, 0.03, 0.5, 0, 0.02, -0.8), C("#c7a964")), // straw in front
  ];
  return protoGeo(parts);
}

/** A stake-out post with a ring. */
export function stakeGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(cyl(0.035, 0.04, 0.5, 5, 0, 0.25, 0), WOOD_D),
    part(new THREE.TorusGeometry(0.05, 0.008, 3, 8).rotateX(Math.PI / 2).translate(0, 0.42, 0), IRON),
  ]);
}

/**
 * Kota: a six-sided log hut with a steep roof and a smoke cap, ~5 m across. The door faces -z. The window glass is
 * a separate unlit mesh (kotaGlowGeo) so it shines at night.
 */
export function kotaGeo(): THREE.BufferGeometry {
  const R = 2.5,
    H = 1.7;
  const parts: Part[] = [];
  // walls: stacked log rings (hexagonal prisms, alternating shade)
  for (let i = 0; i < 7; i++)
    parts.push(
      part(new THREE.CylinderGeometry(R, R, H / 7 - 0.01, 6, 1).rotateY(Math.PI / 6).translate(0, 0.12 + (i + 0.5) * (H / 7), 0), i % 2 ? WOOD : WOOD_D),
    );
  parts.push(part(new THREE.CylinderGeometry(R + 0.12, R + 0.12, 0.14, 6).rotateY(Math.PI / 6).translate(0, 0.07, 0), C("#4a4744"))); // plinth
  // roof: dark shingles, snow on the lower two thirds, the smoke cap on top
  parts.push(part(new THREE.ConeGeometry(R + 0.55, 2.5, 6, 1).rotateY(Math.PI / 6).translate(0, H + 0.1 + 1.25, 0), C("#2e2a28")));
  parts.push(
    part(
      deform(new THREE.ConeGeometry(R + 0.62, 2.5, 6, 3).rotateY(Math.PI / 6).translate(0, H + 0.17 + 1.25, 0), (v) =>
        v.y > H + 1.75 ? v.set(v.x * 0.9, Math.min(v.y, H + 1.82), v.z * 0.9) : v,
      ),
      SNOW,
    ),
  );
  parts.push(part(cyl(0.3, 0.34, 0.5, 6, 0, H + 2.6, 0), IRON));
  parts.push(part(new THREE.ConeGeometry(0.5, 0.25, 6).translate(0, H + 3.0, 0), IRON));
  // door (plank, with a frame) on the -z wall; the wall there is at z = -R cos(30°)
  const zw = -R * Math.cos(Math.PI / 6);
  parts.push(part(box(1.05, 1.7, 0.1, 0, 0.95, zw - 0.03), TRIM));
  parts.push(part(box(0.85, 1.55, 0.1, 0, 0.9, zw - 0.07), RED));
  parts.push(part(box(0.05, 0.14, 0.06, 0.3, 0.95, zw - 0.14), IRON));
  parts.push(part(box(1.5, 0.1, 0.9, 0, 0.05, zw - 0.5), WOOD_D)); // step
  // window frames on the two walls next to the door
  for (const s of [-1, 1]) {
    const a = s * (Math.PI / 3);
    const g = box(0.78, 0.68, 0.08)
      .rotateY(-a)
      .translate(Math.sin(a) * -zw * 1.0, 1.05, Math.cos(a) * zw * 1.0);
    parts.push(part(g, TRIM));
  }
  return protoGeo(parts);
}
/** the two window panes of the kota (unlit, warm) */
export function kotaGlowGeo(): THREE.BufferGeometry {
  const R = 2.5,
    zw = -R * Math.cos(Math.PI / 6);
  const gs: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const a = s * (Math.PI / 3);
    gs.push(new THREE.PlaneGeometry(0.62, 0.52).rotateY(Math.PI - a).translate(Math.sin(a) * -(zw - 0.05), 1.05, Math.cos(a) * (zw - 0.05)));
  }
  const parts = gs.map((g) => part(g, C("#ffffff")));
  return protoGeo(parts);
}

/** Open-fronted snowmobile shelter, falu red with white corner boards, 6.4 x 3.2 m; the open side faces -z. */
export function shedGeo(): THREE.BufferGeometry {
  const W = 6.4,
    D = 3.2,
    H = 2.5;
  const parts: Part[] = [
    part(box(W, H, 0.12, 0, H / 2, D / 2), RED),
    part(box(0.12, H, D, -W / 2, H / 2, 0), RED),
    part(box(0.12, H, D, W / 2, H / 2, 0), RED),
    part(box(W + 0.5, 0.12, D + 0.9, 0, H + 0.18, -0.15).rotateX(0.1), C("#2e2a28")),
    part(
      deform(box(W + 0.56, 0.28, D + 0.96, 0, H + 0.38, -0.15).rotateX(0.1), (v) => v),
      SNOW,
    ),
    part(box(W, 0.2, 0.14, 0, H - 0.1, -D / 2), TRIM), // lintel
    part(box(W - 0.3, 0.05, 0.45, 0, 1.5, D / 2 - 0.3), WOOD), // helmet shelf
    part(box(1.2, 0.8, 0.5, -W / 2 + 0.9, 0.4, D / 2 - 0.4), WOOD_D), // work bench
    part(cyl(0.29, 0.29, 0.88, 10, W / 2 - 0.6, 0.44, D / 2 - 0.55), C("#2f5b3a")), // fuel drum
    part(box(0.34, 0.46, 0.16, W / 2 - 1.3, 0.23, D / 2 - 0.3), C("#b3262b")), // jerry can
  ];
  for (const x of [-W / 2, 0, W / 2]) parts.push(part(box(0.16, H, 0.16, x, H / 2, -D / 2), TRIM));
  const HELM = ["#d9a400", "#1f5fae", "#b3262b", "#e8e8e8", "#2b2b2f", "#3f8f5a", "#e8701a"];
  HELM.forEach((h, i) => parts.push(ell(0.14, 0.13, 0.16, C(h), -2.2 + i * 0.72, 1.66, D / 2 - 0.3, 8)));
  return protoGeo(parts);
}

/**
 * Booking kiosk for the village: a small plank booth with a serving hatch, a pitched roof under snow and a sign
 * board on the roof (the text is a separate textured quad). 2.6 x 2.0 m, the hatch faces -z.
 */
export function kioskGeo(): THREE.BufferGeometry {
  const W = 2.6,
    D = 2.0,
    H = 2.3,
    BLUE = C("#27425e");
  const parts: Part[] = [
    part(box(W, 1.0, 0.1, 0, 0.5, -D / 2), BLUE), // front, below the hatch
    part(box(W, 0.45, 0.1, 0, H - 0.22, -D / 2), BLUE), // above the hatch
    part(box(0.5, H, 0.1, -W / 2 + 0.25, H / 2, -D / 2), BLUE),
    part(box(0.5, H, 0.1, W / 2 - 0.25, H / 2, -D / 2), BLUE),
    part(box(W, H, 0.1, 0, H / 2, D / 2), BLUE),
    part(box(0.1, H, D, -W / 2, H / 2, 0), BLUE),
    part(box(0.1, H, D, W / 2, H / 2, 0), BLUE),
    part(box(W + 0.1, 0.07, 0.5, 0, 1.03, -D / 2 - 0.12), WOOD_L), // counter
    part(box(W - 0.2, 0.06, D - 0.2, 0, 0.08, 0), WOOD_D), // floor
    part(box(0.5, 0.36, 0.04, -0.7, 1.26, -D / 2 - 0.2).rotateX(0), TRIM), // brochure stand
    part(box(0.12, 0.3, 0.02, -0.82, 1.26, -D / 2 - 0.23), C("#3f8f5a")),
    part(box(0.12, 0.3, 0.02, -0.68, 1.26, -D / 2 - 0.23), C("#d9a400")),
    part(box(0.12, 0.3, 0.02, -0.54, 1.26, -D / 2 - 0.23), C("#b3262b")),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(box(0.1, H, 0.1, s * (W / 2), H / 2, -D / 2), TRIM));
    parts.push(
      part(
        box(W / 2 + 0.5, 0.08, D + 0.6, s * (W / 4 + 0.1), H + 0.33, 0)
          .rotateZ(-s * 0.42)
          .translate(s * 0.0, 0.0, 0),
        C("#2e2a28"),
      ),
    );
    parts.push(part(box(W / 2 + 0.52, 0.2, D + 0.64, s * (W / 4 + 0.1), H + 0.47, 0).rotateZ(-s * 0.42), SNOW));
  }
  // gable infill
  parts.push(
    part(
      new THREE.CylinderGeometry(0.01, W / 2 + 0.02, 0.62, 4, 1)
        .rotateY(Math.PI / 4)
        .scale(1, 1, 0.08 / (W / 2))
        .translate(0, H + 0.3, -D / 2),
      BLUE,
    ),
  );
  parts.push(
    part(
      new THREE.CylinderGeometry(0.01, W / 2 + 0.02, 0.62, 4, 1)
        .rotateY(Math.PI / 4)
        .scale(1, 1, 0.08 / (W / 2))
        .translate(0, H + 0.3, D / 2),
      BLUE,
    ),
  );
  return protoGeo(parts);
}
/** the lit inside of the kiosk hatch (unlit, warm) */
export function kioskGlowGeo(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(1.5, 0.85).rotateY(Math.PI).translate(0, 1.5, 0.9);
}

/** Feeding trough with a heap of pale reindeer lichen. */
export function troughGeo(): THREE.BufferGeometry {
  const L = C("#c9d2b0");
  const parts: Part[] = [
    part(box(1.3, 0.08, 0.5, 0, 0.55, 0), WOOD),
    part(box(1.3, 0.2, 0.05, 0, 0.66, -0.25), WOOD_L),
    part(box(1.3, 0.2, 0.05, 0, 0.66, 0.25), WOOD_L),
    part(box(0.05, 0.2, 0.5, -0.65, 0.66, 0), WOOD_L),
    part(box(0.05, 0.2, 0.5, 0.65, 0.66, 0), WOOD_L),
    ell(0.5, 0.14, 0.2, L, 0, 0.7, 0, 7),
    ell(0.2, 0.1, 0.16, C("#dbe2c6"), 0.25, 0.76, 0.03, 6),
  ];
  for (const sx of [-0.55, 0.55]) for (const sz of [-0.2, 0.2]) parts.push(part(box(0.07, 0.55, 0.07, sx, 0.275, sz), WOOD_D));
  return protoGeo(parts);
}

/** A log to sit on, snow on top (aurora spot). */
export function benchLogGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(new THREE.CylinderGeometry(0.2, 0.2, 2.4, 7).rotateZ(Math.PI / 2).translate(0, 0.2, 0), WOOD),
    part(box(2.3, 0.07, 0.3, 0, 0.42, 0), C("#8d8478")), // a hide to sit on
  ]);
}

/** Lamp post for the yards: a pole with an arm; the lantern itself is lanternGeo / lanternGlassGeo at [0.35, 2.55, 0]. */
export function lampPostGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(cyl(0.05, 0.065, 2.9, 6, 0, 1.45, 0), WOOD_D),
    pole(0, 2.82, 0, 0.38, 2.82, 0, 0.025, WOOD_D),
    part(box(0.14, 0.05, 0.14, 0, 2.93, 0), SNOW),
  ]);
}

/** Trail stake, 1.5 m: a thin pole with a coloured, reflective top (orange cross for the snowmobile route). */
export function trailStakeGeo(top: string, cross: boolean): THREE.BufferGeometry {
  const parts: Part[] = [part(cyl(0.018, 0.022, 1.5, 5, 0, 0.75, 0), C("#c8c2b4")), part(cyl(0.024, 0.024, 0.2, 5, 0, 1.38, 0), C(top))];
  if (cross) {
    parts.push(part(box(0.34, 0.05, 0.015, 0, 1.56, 0).rotateZ(Math.PI / 4), C(top)));
    parts.push(part(box(0.34, 0.05, 0.015, 0, 1.56, 0).rotateZ(-Math.PI / 4), C(top)));
  }
  return protoGeo(parts);
}

/**
 * Round-pole fence through the given ground points (world coords relative to `ox, oz`; y = ground height there):
 * a post at every point, two rails between neighbours. skip = segment indices left open (gates).
 */
export function fenceGeo(pts: [number, number, number][], closed: boolean, skip: Set<number> = new Set()): THREE.BufferGeometry {
  const parts: Part[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y, z] = pts[i];
    parts.push(part(cyl(0.055, 0.065, 1.35, 5, x, y + 0.6, z), WOOD_D));
    parts.push(ell(0.08, 0.04, 0.08, SNOW, x, y + 1.29, z, 5));
    const j = i + 1;
    if ((j >= n && !closed) || skip.has(i)) continue;
    const [bx, by, bz] = pts[j % n];
    for (const h of [0.45, 0.95]) parts.push(pole(x, y + h, z, bx, by + h, bz, 0.04, h > 0.6 ? WOOD : WOOD_L, 5));
  }
  return protoGeo(parts);
}

/** Signboard on two posts; the face is `signFace()` on both sides. w x h = the board, bottom edge at `lift`. */
export function signPostGeo(w: number, h: number, lift: number): THREE.BufferGeometry {
  const parts: Part[] = [part(box(w + 0.1, h + 0.1, 0.05, 0, lift + h / 2, 0), WOOD_D), part(box(w + 0.24, 0.07, 0.14, 0, lift + h + 0.1, 0), SNOW)];
  for (const s of [-1, 1]) parts.push(part(cyl(0.05, 0.06, lift + h + 0.05, 5, s * (w / 2 - 0.08), (lift + h) / 2, 0.06), WOOD_D));
  return protoGeo(parts);
}

/** Painted sign face: a big line, smaller lines under it. Returns a texture (cream on dark green by default). */
export function signTexture(title: string, lines: string[], w: number, h: number, bg = "#20382c", fg = "#f1ead6"): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  const pxm = 220;
  cv.width = Math.min(1024, Math.round(w * pxm));
  cv.height = Math.min(512, Math.round(h * pxm));
  const g = cv.getContext("2d")!;
  g.fillStyle = bg;
  g.fillRect(0, 0, cv.width, cv.height);
  g.strokeStyle = fg;
  g.lineWidth = Math.max(3, cv.height * 0.02);
  g.strokeRect(g.lineWidth * 1.5, g.lineWidth * 1.5, cv.width - g.lineWidth * 3, cv.height - g.lineWidth * 3);
  g.fillStyle = fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const rows = 1.5 + lines.length;
  let size = (cv.height * 0.8) / rows;
  const fit = (text: string, px: number, weight: string): number => {
    g.font = `${weight} ${px}px "Helvetica Neue", Arial, sans-serif`;
    const tw = g.measureText(text).width;
    return tw > cv.width * 0.88 ? (px * cv.width * 0.88) / tw : px;
  };
  const ts = fit(title, size * 1.35, "800");
  g.font = `800 ${ts}px "Helvetica Neue", Arial, sans-serif`;
  const top = cv.height * 0.1 + (size * 1.5) / 2;
  g.fillText(title, cv.width / 2, lines.length ? top : cv.height / 2);
  size *= 0.78;
  lines.forEach((l, i) => {
    const ls = fit(l, size, "600");
    g.font = `600 ${ls}px "Helvetica Neue", Arial, sans-serif`;
    g.fillText(l, cv.width / 2, cv.height * 0.1 + (cv.height * 0.8 * (1.5 + i + 0.5)) / rows);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Soft round glow (ground light pools, the fire). */
export function glowTexture(): THREE.Texture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const g = cv.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.4, "rgba(255,255,255,0.45)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export { ROPE };
