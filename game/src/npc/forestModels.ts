/**
 * (forest) Low-poly, vertex-coloured models for the small woodland animals and props of src/npc/forestLife.ts.
 * Every model faces -z with its origin on the ground (birds: the feet). Bodies include the head; legs and wings
 * are shared unit meshes (one InstancedMesh each, tinted per instance), so a whole kind is one draw call.
 * Sizes are real: a mountain hare is ~55 cm, a red fox ~1 m with its tail, a willow ptarmigan ~38 cm.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const col = new THREE.Color(c);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}
function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("forest model merge failed");
  m.computeBoundingSphere();
  return m;
}
/** ellipsoid */
const ell = (rx: number, ry: number, rz: number, c: number, x: number, y: number, z: number, seg = 8) =>
  prep(new THREE.SphereGeometry(1, seg, Math.max(4, Math.round(seg * 0.7))), c)
    .scale(rx, ry, rz)
    .translate(x, y, z);
/** cone pointing along -z (snouts, beaks) */
const snout = (r: number, len: number, c: number, x: number, y: number, z: number, droop = 0, seg = 6) =>
  prep(new THREE.ConeGeometry(r, len, seg), c)
    .rotateX(-Math.PI / 2 - droop)
    .translate(x, y, z);
/** upright cone (ears) */
const ear = (r: number, h: number, c: number, x: number, y: number, z: number, tilt = 0, back = 0) =>
  prep(new THREE.ConeGeometry(r, h, 4), c)
    .rotateZ(tilt)
    .rotateX(back)
    .translate(x, y, z);

const BLACK = 0x141212;

// ---------------------------------------------------------------- mammals

/** Mountain hare (metsäjänis / rusakko's northern cousin) in winter white: black ear tips and eyes, big hind feet. */
export function hareGeo(): THREE.BufferGeometry {
  const W = 0xf3f1ec,
    W2 = 0xe4e0d8,
    EYE = 0x1a1410;
  const parts = [
    ell(0.12, 0.12, 0.18, W, 0, 0.17, 0.02), // body (hunched)
    ell(0.13, 0.12, 0.12, W2, 0, 0.14, 0.11), // haunch
    ell(0.07, 0.072, 0.085, W, 0, 0.27, -0.14), // head
    ell(0.045, 0.04, 0.05, W2, 0, 0.245, -0.205), // muzzle
    ell(0.012, 0.01, 0.01, 0x6a5550, 0, 0.255, -0.252, 5), // nose
    ell(0.04, 0.03, 0.03, W, 0, 0.17, 0.215, 6), // scut
  ];
  for (const s of [-1, 1]) {
    // long ears, laid a little back, black tips (the field mark)
    parts.push(
      prep(new THREE.SphereGeometry(1, 6, 5), W2)
        .scale(0.028, 0.125, 0.014)
        .rotateX(0.2)
        .rotateZ(-s * 0.2)
        .translate(s * 0.04, 0.4, -0.12),
    );
    parts.push(
      prep(new THREE.SphereGeometry(1, 5, 4), BLACK)
        .scale(0.022, 0.03, 0.013)
        .rotateX(0.2)
        .rotateZ(-s * 0.2)
        .translate(s * 0.062, 0.505, -0.1),
    );
    parts.push(ell(0.016, 0.018, 0.012, EYE, s * 0.052, 0.29, -0.175, 5));
    parts.push(ell(0.04, 0.026, 0.13, W2, s * 0.075, 0.024, 0.04, 6)); // hind foot (snowshoe)
    parts.push(ell(0.05, 0.075, 0.08, W, s * 0.08, 0.11, 0.1, 6)); // thigh
    parts.push(ell(0.022, 0.06, 0.022, W, s * 0.04, 0.06, -0.1, 5)); // front leg
  }
  return merge(parts);
}

/** Red fox: rusty orange, white bib / cheeks / tail tip, black ear backs; legs are separate (black "stockings"). */
export function foxGeo(): THREE.BufferGeometry {
  const O = 0xc0561d,
    O2 = 0xa8471a,
    W = 0xeeeae2;
  const parts = [
    ell(0.1, 0.11, 0.26, O, 0, 0.36, 0), // body
    ell(0.08, 0.08, 0.14, W, 0, 0.31, -0.18), // bib / belly front
    ell(0.07, 0.085, 0.1, O, 0, 0.42, -0.25), // neck
    ell(0.075, 0.068, 0.085, O, 0, 0.47, -0.32), // head
    ell(0.058, 0.04, 0.06, W, 0, 0.445, -0.36), // white cheeks
    snout(0.038, 0.14, O2, 0, 0.455, -0.44, 0.08), // long muzzle
    ell(0.016, 0.014, 0.016, BLACK, 0, 0.448, -0.515, 5), // nose
    prep(new THREE.SphereGeometry(1, 8, 6), O)
      .scale(0.075, 0.075, 0.25)
      .rotateX(0.35)
      .translate(0, 0.3, 0.38), // brush
    prep(new THREE.SphereGeometry(1, 6, 5), W)
      .scale(0.05, 0.05, 0.08)
      .rotateX(0.35)
      .translate(0, 0.215, 0.6), // white tail tip
  ];
  for (const s of [-1, 1]) {
    parts.push(ear(0.04, 0.1, BLACK, s * 0.045, 0.55, -0.305, -s * 0.2));
    parts.push(ell(0.012, 0.012, 0.01, 0xd9b44a, s * 0.035, 0.49, -0.39, 5)); // eye
  }
  return merge(parts);
}

/** Wolverine (ahma): dark brown, a pale band along the flanks and over the rump, pale brow, bushy tail. */
export function wolverineGeo(): THREE.BufferGeometry {
  const D = 0x33251b,
    P = 0x9a7a52;
  const parts = [
    ell(0.15, 0.135, 0.3, D, 0, 0.34, 0),
    ell(0.152, 0.045, 0.25, P, 0, 0.37, 0.04), // the pale side stripe
    ell(0.12, 0.12, 0.12, D, 0, 0.37, 0.25), // rump
    ell(0.1, 0.085, 0.11, D, 0, 0.37, -0.33), // head
    ell(0.085, 0.03, 0.06, 0x6e5a44, 0, 0.43, -0.32), // pale brow
    snout(0.05, 0.1, 0x261a12, 0, 0.35, -0.44, 0.1),
    ell(0.018, 0.015, 0.015, BLACK, 0, 0.345, -0.495, 5),
    prep(new THREE.SphereGeometry(1, 7, 5), D)
      .scale(0.06, 0.06, 0.16)
      .rotateX(0.3)
      .translate(0, 0.32, 0.42), // tail
  ];
  for (const s of [-1, 1]) parts.push(ell(0.03, 0.03, 0.02, D, s * 0.07, 0.45, -0.28, 5));
  return merge(parts);
}

/** Red squirrel (orava): red-brown, pale belly, ear tufts, the bushy tail curled up over the back. Faces -z, "up" = +y. */
export function squirrelGeo(): THREE.BufferGeometry {
  const R = 0x8c4a26,
    R2 = 0x74391c,
    W = 0xe8dccb;
  const parts = [
    ell(0.05, 0.055, 0.09, R, 0, 0.07, 0),
    ell(0.038, 0.035, 0.07, W, 0, 0.045, -0.01),
    ell(0.04, 0.04, 0.045, R, 0, 0.1, -0.09), // head
    ell(0.012, 0.012, 0.01, BLACK, 0, 0.095, -0.135, 5),
    prep(new THREE.SphereGeometry(1, 7, 5), R2)
      .scale(0.045, 0.12, 0.04)
      .rotateX(-0.5)
      .translate(0, 0.16, 0.12), // tail up
    prep(new THREE.SphereGeometry(1, 6, 4), R2)
      .scale(0.04, 0.05, 0.035)
      .translate(0, 0.27, 0.08), // tail curl
  ];
  for (const s of [-1, 1]) {
    parts.push(ear(0.012, 0.04, R2, s * 0.022, 0.145, -0.08, -s * 0.15));
    parts.push(ell(0.008, 0.008, 0.008, BLACK, s * 0.026, 0.11, -0.115, 4));
  }
  return merge(parts);
}

/** Finnish spitz (suomenpystykorva): fox-red gold, pale chest, pricked ears, the tail curled over the back. */
export function dogGeo(): THREE.BufferGeometry {
  const G = 0xbf6e2a,
    L = 0xe2b07a;
  const parts = [
    ell(0.11, 0.12, 0.25, G, 0, 0.42, 0),
    ell(0.09, 0.1, 0.1, L, 0, 0.4, -0.2), // chest
    ell(0.08, 0.1, 0.1, G, 0, 0.52, -0.25), // ruff / neck
    ell(0.08, 0.075, 0.085, G, 0, 0.6, -0.32), // head
    snout(0.04, 0.12, L, 0, 0.58, -0.42, 0.05),
    ell(0.016, 0.014, 0.016, BLACK, 0, 0.575, -0.485, 5),
    prep(new THREE.TorusGeometry(0.07, 0.035, 5, 8, Math.PI * 1.4), G)
      .rotateY(Math.PI / 2)
      .translate(0, 0.6, 0.2), // curled tail
  ];
  for (const s of [-1, 1]) {
    parts.push(ear(0.035, 0.09, G, s * 0.04, 0.68, -0.3, -s * 0.1));
    parts.push(ell(0.011, 0.011, 0.01, BLACK, s * 0.035, 0.62, -0.385, 4));
  }
  return merge(parts);
}

// ---------------------------------------------------------------- birds

/** Willow ptarmigan (riekko) in winter: all white, black tail, black beak and eye, a hint of red over the eye. */
export function ptarmiganGeo(): THREE.BufferGeometry {
  const W = 0xf4f3ef,
    W2 = 0xe2e0da;
  const parts = [
    ell(0.1, 0.09, 0.14, W, 0, 0.11, 0),
    ell(0.08, 0.06, 0.1, W2, 0, 0.07, 0.01),
    ell(0.04, 0.04, 0.045, W, 0, 0.19, -0.13),
    ell(0.045, 0.05, 0.05, W, 0, 0.15, -0.1), // neck
    snout(0.011, 0.025, BLACK, 0, 0.185, -0.175, 0.3),
    ell(0.06, 0.016, 0.05, BLACK, 0, 0.12, 0.14, 6), // black tail
  ];
  for (const s of [-1, 1]) {
    parts.push(ell(0.008, 0.008, 0.007, BLACK, s * 0.032, 0.198, -0.15, 4));
    parts.push(ell(0.009, 0.005, 0.012, 0xc42a20, s * 0.03, 0.214, -0.145, 4)); // red comb
  }
  return merge(parts);
}

/** Siberian jay (kuukkeli): fluffy grey, a dark sooty cap, rusty tail and rump. */
export function jayGeo(): THREE.BufferGeometry {
  const G = 0x82807c,
    D = 0x3a3634,
    RU = 0xb4602c;
  const parts = [
    ell(0.065, 0.068, 0.095, G, 0, 0.1, 0),
    ell(0.05, 0.05, 0.06, 0xa08068, 0, 0.075, 0.03), // buff belly
    ell(0.048, 0.048, 0.05, G, 0, 0.17, -0.07),
    ell(0.05, 0.03, 0.05, D, 0, 0.19, -0.065), // cap
    snout(0.01, 0.025, BLACK, 0, 0.165, -0.12),
    ell(0.032, 0.012, 0.09, RU, 0, 0.1, 0.13, 6), // rusty tail
    ell(0.045, 0.03, 0.04, RU, 0, 0.12, 0.07, 6), // rump
  ];
  for (const s of [-1, 1]) parts.push(ell(0.008, 0.008, 0.007, BLACK, s * 0.035, 0.175, -0.1, 4));
  return merge(parts);
}

/** Common raven: big, glossy black, wedge tail, heavy beak. */
export function ravenGeo(): THREE.BufferGeometry {
  const B = 0x101014,
    B2 = 0x1c1c24;
  return merge([
    ell(0.08, 0.08, 0.19, B, 0, 0.16, 0),
    ell(0.06, 0.06, 0.07, B2, 0, 0.24, -0.16),
    snout(0.025, 0.09, B, 0, 0.23, -0.25, 0.1),
    prep(new THREE.ConeGeometry(0.07, 0.18, 4), B)
      .rotateX(Math.PI / 2)
      .scale(1, 0.25, 1)
      .translate(0, 0.16, 0.25), // wedge tail
    ell(0.015, 0.06, 0.015, B, -0.03, 0.05, 0.02, 4),
    ell(0.015, 0.06, 0.015, B, 0.03, 0.05, 0.02, 4),
  ]);
}

/** Capercaillie cock (metso): dark slate, glossy green breast, pale beak, red brow, a fanned tail. */
export function capercaillieGeo(): THREE.BufferGeometry {
  const S = 0x2b2b30,
    GR = 0x1e3328;
  const parts = [
    ell(0.15, 0.15, 0.26, S, 0, 0.26, 0),
    ell(0.12, 0.12, 0.12, GR, 0, 0.3, -0.18),
    ell(0.07, 0.08, 0.07, S, 0, 0.44, -0.24), // head on a long neck
    ell(0.04, 0.05, 0.04, BLACK, 0, 0.38, -0.27, 5), // beard
    snout(0.025, 0.06, 0xd8cfae, 0, 0.44, -0.31, 0.3),
    ell(0.2, 0.025, 0.14, 0x26262a, 0, 0.3, 0.3, 8), // tail
  ];
  for (const s of [-1, 1]) parts.push(ell(0.015, 0.012, 0.025, 0xd02818, s * 0.05, 0.47, -0.25, 4));
  return merge(parts);
}

/** Ural owl (viirupöllö), perched (upright, feathered feet gripping): grey-brown, a pale round facial disc, dark eyes.
 * (owlfix) the bird only: the branch it sits on is owlPerchGeo, drawn at the perch so it stays put when the owl flies. */
export function owlGeo(): THREE.BufferGeometry {
  const G = 0x8b8276,
    F = 0xc8c0b2,
    D = 0x1a1714;
  const parts = [
    ell(0.13, 0.21, 0.12, G, 0, 0.21, 0),
    ell(0.12, 0.11, 0.1, G, 0, 0.47, -0.005), // head (no ear tufts)
    ell(0.1, 0.095, 0.035, F, 0, 0.46, -0.08), // facial disc
    snout(0.012, 0.03, 0xd6c06a, 0, 0.44, -0.12, 0.6),
    ell(0.06, 0.12, 0.04, 0x6e665c, 0, 0.05, 0.1), // tail
  ];
  for (const s of [-1, 1]) {
    parts.push(ell(0.018, 0.018, 0.01, D, s * 0.035, 0.475, -0.11, 5));
    parts.push(ell(0.035, 0.022, 0.05, F, s * 0.045, 0.015, -0.03, 5)); // (owlfix) feathered feet on the branch
  }
  return merge(parts);
}

/** (owlfix) The Ural owl in flight: body level, head forward, tail fanned flat behind, feet tucked into the belly
 * feathers. Faces -z; the body's centre is at y 0.3 (the wings' shoulders, WINGS.owl in forestLife.ts). */
export function owlFlyGeo(): THREE.BufferGeometry {
  const G = 0x8b8276,
    F = 0xc8c0b2,
    D = 0x1a1714;
  const parts = [
    ell(0.13, 0.12, 0.22, G, 0, 0.3, 0.02), // body, level
    ell(0.1, 0.07, 0.16, F, 0, 0.25, 0.03), // paler streaked belly
    ell(0.12, 0.11, 0.1, G, 0, 0.35, -0.19), // head
    ell(0.1, 0.095, 0.035, F, 0, 0.34, -0.265), // facial disc, looking ahead
    snout(0.012, 0.03, 0xd6c06a, 0, 0.32, -0.3, 0.6),
    prep(new THREE.SphereGeometry(1, 7, 4), 0x6e665c)
      .scale(0.09, 0.02, 0.13)
      .translate(0, 0.31, 0.29), // tail, fanned
  ];
  for (const s of [-1, 1]) {
    parts.push(ell(0.018, 0.018, 0.01, D, s * 0.035, 0.36, -0.29, 5));
    parts.push(ell(0.03, 0.022, 0.05, F, s * 0.04, 0.19, 0.12, 5)); // feet tucked under the belly
  }
  return merge(parts);
}

/** (owlfix) The owl's perch: a short snowy branch along x (out from the trunk on +x), its top (where the feet grip)
 * at the origin. A prop of the tree, not of the bird: it stays where it is when the owl flies off. */
export function owlPerchGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(0.035, 0.05, 1.1, 6), 0x3e3026)
      .rotateZ(Math.PI / 2)
      .translate(0.25, -0.045, 0),
    prep(new THREE.CylinderGeometry(0.03, 0.045, 1.0, 6), 0xe8eef6)
      .rotateZ(Math.PI / 2)
      .scale(1, 0.6, 1)
      .translate(0.3, -0.005, 0),
    prep(new THREE.CylinderGeometry(0.012, 0.02, 0.35, 4), 0x3e3026)
      .rotateZ(-0.9)
      .translate(0.62, 0.05, 0.04), // a twig
  ]);
}

// ---------------------------------------------------------------- shared limbs

/** A leg hanging from its pivot: unit radius 1 at the top, length 1 (instance scale = r, len, r). */
export function legUnitGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(1, 0.75, 1, 5), 0xffffff).translate(0, -0.5, 0),
    prep(new THREE.SphereGeometry(0.9, 5, 3), 0xffffff)
      .scale(1, 0.6, 1.4)
      .translate(0, -1, -0.3),
  ]);
}

/** A wing along +x from the shoulder (span 1, chord ~0.45, swept back towards +z), flat; mirror with a negative x scale. */
export function wingUnitGeo(): THREE.BufferGeometry {
  const pos = [
    0, 0, -0.18, 0.55, 0, -0.12, 0, 0, 0.22, 0, 0, 0.22, 0.55, 0, -0.12, 0.55, 0, 0.22, 0.55, 0, -0.12, 1, 0, 0.1, 0.55, 0, 0.22, 0.55, 0, 0.22, 1, 0, 0.1,
    0.85, 0, 0.32,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const n = pos.length / 3;
  g.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(
      new Array(n).fill(0).flatMap(() => [0, 1, 0]),
      3,
    ),
  );
  g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(n * 3).fill(1), 3));
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- props

/** Camera on a tripod (origin = the feet's centre). */
export function tripodGeo(): THREE.BufferGeometry {
  const M = 0x1b1b1e;
  const parts = [ell(0.07, 0.06, 0.1, 0x222226, 0, 1.42, 0, 6), snout(0.04, 0.12, 0x101012, 0, 1.43, -0.12, -0.6, 6)];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    parts.push(
      prep(new THREE.CylinderGeometry(0.012, 0.012, 1.42, 4), M)
        .translate(0, 0.71, 0)
        .rotateX(0.24)
        .rotateY(a)
        .translate(0, 0, 0),
    );
  }
  return merge(parts);
}

/** A hunting rifle (along -z, origin at its middle). */
export function rifleGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.BoxGeometry(0.04, 0.07, 0.5), 0x5a3a22).translate(0, -0.01, 0.22), // stock
    prep(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 5), 0x1e1e22)
      .rotateX(Math.PI / 2)
      .translate(0, 0.02, -0.35),
    prep(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 6), 0x1e1e22)
      .rotateX(Math.PI / 2)
      .translate(0, 0.07, -0.05), // scope
  ]);
}

/** Roasting stick with a makkara (along -z, origin at the grip). */
export function stickGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(0.008, 0.012, 1.1, 4), 0x6a4a30)
      .rotateX(Math.PI / 2)
      .translate(0, 0, -0.55),
    prep(new THREE.CapsuleGeometry(0.022, 0.13, 3, 6), 0x9a4a2a)
      .rotateX(Math.PI / 2)
      .translate(0, 0, -1.08),
  ]);
}

/** Head torch beam (a soft cone along -z) for the night walkers / photographers. */
export function beamGeo(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.9, 6, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, -3);
  return g;
}

/** Laavu (lean-to shelter) with a fire ring, two bench logs and a woodpile; origin at the fire, the shelter behind (+z). */
export function laavuGeo(): THREE.BufferGeometry {
  const LOG = 0x6b4a32,
    LOG2 = 0x5a3c28,
    SNOW = 0xeef3fa,
    ROOF = 0x3a2a20,
    STONE = 0x55524e;
  const parts: THREE.BufferGeometry[] = [];
  // the shelter: back wall of horizontal logs, sloping roof down to the back, side walls; open towards the fire
  const zb = 3.6,
    w = 4.2;
  for (let i = 0; i < 6; i++)
    parts.push(
      prep(new THREE.CylinderGeometry(0.11, 0.11, w, 6), i % 2 ? LOG : LOG2)
        .rotateZ(Math.PI / 2)
        .translate(0, 0.12 + i * 0.2, zb),
    );
  for (const s of [-1, 1]) {
    // side wall: a triangle of logs (low at the back, high at the front)
    for (let i = 0; i < 6; i++) {
      const len = 1.9 - i * 0.25;
      parts.push(
        prep(new THREE.CylinderGeometry(0.1, 0.1, len, 6), i % 2 ? LOG2 : LOG)
          .rotateX(Math.PI / 2)
          .translate(s * (w / 2), 0.12 + i * 0.2, zb - len / 2),
      );
    }
    parts.push(prep(new THREE.CylinderGeometry(0.1, 0.12, 2.6, 6), LOG2).translate(s * (w / 2), 1.3, zb - 1.9)); // front post
  }
  // roof: pitched up towards the open front, snow on top
  const roof = prep(new THREE.BoxGeometry(w + 0.6, 0.12, 2.6), ROOF)
    .rotateX(-0.42)
    .translate(0, 1.95, zb - 0.95);
  const roofSnow = prep(new THREE.BoxGeometry(w + 0.7, 0.25, 2.65), SNOW)
    .rotateX(-0.42)
    .translate(0, 2.13, zb - 0.9);
  parts.push(roof, roofSnow);
  // floor bench inside
  parts.push(prep(new THREE.BoxGeometry(w - 0.3, 0.12, 1.2), 0x7a5a3e).translate(0, 0.35, zb - 0.75));
  // fire ring of stones
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    parts.push(
      prep(new THREE.DodecahedronGeometry(0.14, 0), STONE)
        .scale(1, 0.7, 1)
        .translate(Math.cos(a) * 0.55, 0.06, Math.sin(a) * 0.55),
    );
  }
  // charred logs in the fire
  for (let k = 0; k < 3; k++)
    parts.push(
      prep(new THREE.CylinderGeometry(0.06, 0.07, 0.7, 5), 0x2a1c14)
        .rotateZ(Math.PI / 2 - 0.25)
        .rotateY((k * Math.PI * 2) / 3)
        .translate(0, 0.12, 0),
    );
  // bench logs around the fire (front sides)
  for (const s of [-1, 1]) {
    parts.push(
      prep(new THREE.CylinderGeometry(0.18, 0.18, 2.2, 7), LOG)
        .rotateX(Math.PI / 2)
        .translate(s * 1.9, 0.18, -0.2),
    );
    parts.push(prep(new THREE.BoxGeometry(0.3, 0.08, 2.2), SNOW).translate(s * 1.9, 0.38, -0.2));
  }
  // woodpile beside the shelter
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 5 - r; c++)
      parts.push(
        prep(new THREE.CylinderGeometry(0.09, 0.09, 0.6, 6), c % 2 ? 0xa07850 : 0x8a6440)
          .rotateX(Math.PI / 2)
          .translate(w / 2 + 0.7 + (c - (4 - r) / 2) * 0.19, 0.09 + r * 0.16, zb - 0.6),
      );
  parts.push(prep(new THREE.BoxGeometry(1.1, 0.12, 0.7), SNOW).translate(w / 2 + 0.7, 0.58, zb - 0.6));
  // a trampled snow apron round the fire (slightly blue-grey)
  parts.push(prep(new THREE.CylinderGeometry(2.8, 3.0, 0.04, 16), 0xd2dae6).translate(0, 0.0, 0.4));
  return merge(parts);
}

/** Flames (a few crossed cones; drawn additive, scaled per frame for the flicker). */
export function flameGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    parts.push(prep(new THREE.ConeGeometry(0.16, 0.6, 5, 1, true), k === 0 ? 0xffb040 : 0xff7a20).translate(Math.cos(a) * 0.08, 0.3, Math.sin(a) * 0.08));
  }
  parts.push(prep(new THREE.ConeGeometry(0.08, 0.35, 5, 1, true), 0xfff0a0).translate(0, 0.2, 0));
  return merge(parts);
}
