import * as THREE from "three";

type Geo = THREE.BufferGeometry;
interface Kit {
  prep: (g: Geo, c?: THREE.ColorRepresentation, src?: number, feat?: number, anim?: number, pivot?: number) => Geo;
  fixed: (g: Geo, c: THREE.ColorRepresentation, feat?: number, anim?: number, pivot?: number) => Geo;
  merge: (...g: Geo[]) => Geo;
  FEAT: Record<string, number>;
  PART: Record<string, number>;
  ACC: number;
  INST: number;
  CLOTH: number;
  BLINK: number;
  SWAY: number;
}

type End = [y: number, halfW: number, halfD: number, z?: number];

function block(a: End, b: End): Geo {
  const g = new THREE.BoxGeometry(2, 1, 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const e = p.getY(i) < 0 ? a : b;
    p.setXYZ(i, p.getX(i) * e[1], e[0], p.getZ(i) * e[2] + (e[3] ?? 0));
  }
  g.computeVertexNormals();
  return g;
}
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): Geo => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

type Ring = [y: number, halfW: number, front: number, back: number, x?: number];

/** Eight-sided hull through a stack of rings, open at both ends unless capped. */
function loft(rings: Ring[], cap = true): Geo {
  const pos: number[] = [];
  const at = ([y, w, f, b, x = 0]: Ring): number[][] => [
    [x - w * 0.5, y, -f],
    [x + w * 0.5, y, -f],
    [x + w, y, -f * 0.45],
    [x + w, y, b * 0.5],
    [x + w * 0.55, y, b],
    [x - w * 0.55, y, b],
    [x - w, y, b * 0.5],
    [x - w, y, -f * 0.45],
  ];
  const loops = rings.map(at);
  for (let r = 0; r + 1 < loops.length; r++)
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const [a, b, c, d] = [loops[r][i], loops[r][j], loops[r + 1][i], loops[r + 1][j]];
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  if (cap)
    for (let i = 1; i < 7; i++) {
      const lo = loops[0];
      const hi = loops[loops.length - 1];
      pos.push(...lo[0], ...lo[i], ...lo[i + 1], ...hi[0], ...hi[i + 1], ...hi[i]);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function facet(...p: [number, number, number][]): Geo {
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  for (let i = 1; i + 1 < p.length; i++) pos.push(...p[0], ...p[i], ...p[i + 1]);
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function head(k: Kit): Geo {
  const { FEAT, ACC, INST, SWAY, BLINK } = k;
  const skull = k.prep(
    loft([
      [0.0, 0.05, 0.085, 0.03, 0.004],
      [0.035, 0.074, 0.106, 0.05, 0.003],
      [0.1, 0.086, 0.104, 0.085],
      [0.158, 0.09, 0.1, 0.1],
      [0.182, 0.092, 0.116, 0.105],
      [0.25, 0.086, 0.1, 0.105],
      [0.29, 0.055, 0.06, 0.075],
    ]),
  );
  const neck = k.prep(
    loft([
      [-0.09, 0.072, 0.06, 0.07],
      [0.04, 0.062, 0.05, 0.07],
    ]),
    0xb09890,
  );
  const nose = k.prep(
    loft([
      [0.084, 0.021, 0.128, -0.09, 0.004],
      [0.1, 0.026, 0.146, -0.09, 0.005],
      [0.135, 0.014, 0.13, -0.09, 0.003],
      [0.172, 0.011, 0.112, -0.09],
    ]),
    0xf0c4b4,
  );
  const socket = [-1, 1].map((s) =>
    k.prep(facet([s * 0.012, 0.168, -0.113], [s * 0.06, 0.17, -0.1], [s * 0.064, 0.143, -0.088], [s * 0.02, 0.138, -0.107]), 0x5a4038),
  );
  const eye = [-1, 1].map((s) =>
    k.prep(facet([s * 0.026, 0.158, -0.114], [s * 0.05, 0.157, -0.106], [s * 0.05, 0.149, -0.104], [s * 0.026, 0.15, -0.112]), 0x14100e, 1, 0, BLINK),
  );
  const cheek = [-1, 1].map((s) =>
    k.prep(facet([s * 0.03, 0.12, -0.108], [s * 0.076, 0.13, -0.07], [s * 0.066, 0.05, -0.066], [s * 0.044, 0.062, -0.1]), 0xb88c7c, INST),
  );
  const brow = [-1, 1].map((s) => k.prep(box(0.052, 0.014, 0.02, s * 0.036, 0.178 + (s > 0 ? 0.006 : 0), -0.112), 0x9a9a9a, ACC));
  const mouth = (x0: number, y0: number, x1: number, y1: number, h: number, feat: number) =>
    k.prep(facet([x0, y0, -0.11], [x1, y1, -0.11], [x1, y1 - h, -0.111], [x0, y0 - h, -0.111]), 0x4a2420, 1, feat);
  const ear = [-1, 1].map((s) => k.prep(box(0.014, 0.05, 0.03, s * 0.094, 0.14, 0.02), 0xd8a898));
  const hair = [
    k.prep(
      loft([
        [0.05, 0.08, -0.03, 0.1],
        [0.15, 0.1, 0.0, 0.118],
        [0.23, 0.1, 0.05, 0.12],
        [0.3, 0.07, 0.07, 0.09],
      ]),
      0xffffff,
      ACC,
      FEAT.HAIR,
    ),
    k.prep(
      loft([
        [0.225, 0.098, 0.112, 0.05, 0.004],
        [0.27, 0.092, 0.118, 0.05, 0.01],
        [0.305, 0.05, 0.06, 0.05],
      ]),
      0xe0e0e0,
      ACC,
      FEAT.HAIR,
    ),
  ];
  const beard = k.prep(
    loft([
      [-0.07, 0.034, 0.09, -0.02, 0.012],
      [-0.01, 0.07, 0.118, 0.0, 0.006],
      [0.05, 0.088, 0.116, 0.02],
      [0.078, 0.092, 0.106, 0.03],
      [0.12, 0.094, 0.06, 0.03],
    ]),
    0xe0e0e0,
    ACC,
    FEAT.BEARD,
  );
  const tache = [-1, 1].map((s) =>
    k.prep(
      facet([0, 0.094, -0.15], [s * 0.034, 0.094, -0.138], [s * 0.072, 0.034 - (s > 0 ? 0.01 : 0), -0.112], [s * 0.04, 0.044, -0.134], [0, 0.062, -0.146]),
      0xffffff,
      ACC,
      FEAT.MUSTACHE,
    ),
  );
  const braids = [-1, 1].map((s) =>
    k.prep(block([-0.13, 0.012, 0.012, 0.0], [0.1, 0.026, 0.024, 0.02]), 0xffffff, ACC, FEAT.BRAIDS, SWAY, 0.1).translate(s * 0.09, 0, 0),
  );
  const pony = k.prep(block([-0.08, 0.014, 0.014, 0.14], [0.17, 0.036, 0.034, 0.12]), 0xffffff, ACC, FEAT.PONYTAIL, SWAY, 0.13);
  return k.merge(
    skull,
    neck,
    nose,
    ...socket,
    ...eye,
    ...cheek,
    ...brow,
    mouth(-0.026, 0.062, 0.03, 0.068, 0.007, FEAT.SMILE),
    mouth(-0.016, 0.07, 0.016, 0.07, 0.03, FEAT.MOUTH_O),
    mouth(-0.028, 0.064, 0.026, 0.06, 0.007, FEAT.FLAT),
    ...ear,
    ...hair,
    beard,
    ...tache,
    ...braids,
    pony,
  );
}

function beanie(k: Kit): Geo {
  const { FEAT } = k;
  return k.merge(
    k.prep(
      loft([
        [0.195, 0.102, 0.122, 0.12],
        [0.24, 0.104, 0.12, 0.122],
      ]),
      0xb0b0b0,
    ),
    k.prep(
      loft([
        [0.24, 0.1, 0.112, 0.12],
        [0.3, 0.09, 0.09, 0.13],
        [0.345, 0.045, 0.02, 0.13, 0.008],
      ]),
    ),
    k.fixed(
      loft([
        [0.2, 0.106, 0.134, 0.125],
        [0.236, 0.106, 0.134, 0.125],
      ]),
      0x16181a,
      FEAT.GOGGLES_UP,
    ),
  );
}

function helmet(k: Kit): Geo {
  return k.merge(
    k.prep(
      loft([
        [0.1, 0.112, 0.0, 0.12],
        [0.2, 0.118, 0.125, 0.13],
        [0.28, 0.108, 0.115, 0.125],
        [0.33, 0.062, 0.06, 0.08],
      ]),
    ),
    k.prep(box(0.2, 0.014, 0.05, 0, 0.215, -0.135), 0x707070),
    k.fixed(
      loft([
        [0.125, 0.092, 0.128, 0.0],
        [0.17, 0.1, 0.134, 0.0],
        [0.198, 0.096, 0.128, 0.0],
      ]),
      0x1a1c1e,
    ),
    k.fixed(facet([-0.05, 0.19, -0.134], [0.0, 0.19, -0.137], [0.02, 0.135, -0.134], [-0.02, 0.135, -0.134]), 0x8a8468),
  );
}

function fur(k: Kit): Geo {
  const flapUp = k.prep(box(0.03, 0.115, 0.13, 0.112, 0.255, 0.015).rotateZ(-0.12), 0x8c7c70);
  const flapDown = k.prep(
    loft([
      [0.0, 0.012, 0.03, 0.05, -0.106],
      [0.06, 0.017, 0.05, 0.08, -0.108],
      [0.21, 0.017, 0.06, 0.09, -0.1],
    ]),
    0x8c7c70,
  );
  const string = k.fixed(box(0.008, 0.1, 0.008, -0.106, -0.04, 0.0), 0x7b6f5e);
  return k.merge(
    k.prep(
      loft([
        [0.2, 0.1, 0.108, 0.122],
        [0.28, 0.102, 0.1, 0.12],
        [0.335, 0.07, 0.06, 0.09, 0.008],
      ]),
    ),
    k.prep(
      loft([
        [0.198, 0.1, 0.124, 0.0, 0.0],
        [0.275, 0.09, 0.132, 0.0, 0.006],
      ]),
      0x8c7c70,
    ),
    flapUp,
    flapDown,
    string,
    k.fixed(
      loft([
        [0.222, 0.108, 0.138, 0.128],
        [0.242, 0.108, 0.138, 0.128],
      ]),
      0x16181a,
    ),
    k.fixed(box(0.05, 0.036, 0.03, 0.006, 0.234, -0.148), 0x3a3c3e),
    k.fixed(box(0.03, 0.024, 0.006, 0.006, 0.234, -0.166), 0xfff0b8),
  );
}

function band(k: Kit, rings: Ring[], feat = 0): Geo[] {
  const [lo, hi] = rings;
  const third = (t: number) => lo.map((v, i) => (v ?? 0) + ((hi[i] ?? 0) - (v ?? 0)) * t) as Ring;
  return [
    k.prep(loft([lo, hi], false), 0xffffff, k.ACC, feat),
    k.prep(
      loft(
        [third(0.35), third(0.65)].map((r) => [r[0], r[1] + 0.004, r[2] + 0.004, r[3] + 0.004, r[4]] as Ring),
        false,
      ),
      0xc8ccc8,
      1,
      feat,
    ),
  ];
}

function torso(k: Kit): Geo {
  const { FEAT, ACC, INST } = k;
  const body = k.prep(
    loft([
      [-0.17, 0.172, 0.125, 0.135],
      [-0.03, 0.19, 0.188, 0.13, 0.006],
      [0.1, 0.196, 0.198, 0.125, 0.006],
      [0.24, 0.202, 0.172, 0.135],
      [0.4, 0.21, 0.142, 0.155],
      [0.5, 0.17, 0.105, 0.15],
      [0.575, 0.088, 0.075, 0.11],
    ]),
  );
  const stripe = band(
    k,
    [
      [0.255, 0.21, 0.177, 0.145],
      [0.325, 0.213, 0.166, 0.152],
    ],
    FEAT.STRIPE,
  );
  const placket = k.prep(facet([0.018, 0.5, -0.112], [-0.022, 0.5, -0.112], [-0.016, 0.1, -0.204], [0.022, 0.1, -0.204]), 0x585858, INST);
  const placketLow = k.prep(facet([0.022, 0.1, -0.204], [-0.016, 0.1, -0.204], [-0.014, -0.15, -0.14], [0.022, -0.15, -0.14]), 0x585858, INST);
  const chest = k.prep(
    facet([0.05, 0.42, -0.146], [0.15, 0.42, -0.108], [0.15, 0.335, -0.122], [0.05, 0.335, -0.166]).translate(0, 0, -0.01),
    0x808080,
    INST,
    FEAT.POCKETS,
  );
  const radio = [
    k.fixed(box(0.05, 0.1, 0.034, -0.115, 0.4, -0.155), 0x16181a, FEAT.POCKETS),
    k.fixed(box(0.01, 0.11, 0.01, -0.1, 0.5, -0.15), 0x16181a, FEAT.POCKETS),
  ];
  const grease = k.prep(
    facet([0.05, 0.05, -0.205], [0.13, 0.08, -0.135], [0.12, -0.04, -0.14], [0.07, -0.06, -0.19]).translate(0, 0, -0.008),
    0x4c4440,
    INST,
    FEAT.POCKETS,
  );
  const trim = k.prep(
    loft(
      [
        [0.52, 0.14, 0.12, 0.17],
        [0.6, 0.15, 0.13, 0.19],
        [0.66, 0.13, 0.1, 0.18],
      ],
      false,
    ),
    0xd0d0d0,
    ACC,
    FEAT.FUR_TRIM,
  );
  const pack = k.merge(
    k.prep(
      loft([
        [0.0, 0.14, -0.1, 0.27],
        [0.2, 0.16, -0.1, 0.31],
        [0.42, 0.12, -0.1, 0.25],
      ]),
      0xffffff,
      ACC,
      FEAT.BACKPACK,
    ),
  );
  return k.merge(body, ...stripe, placket, placketLow, chest, ...radio, grease, trim, pack);
}

export function retroParts(k: Kit): Record<number, Geo> {
  const { FEAT, PART, ACC, INST } = k;
  const glove = k.merge(
    k.prep(
      loft([
        [-0.285, 0.055, 0.058, 0.055],
        [-0.2, 0.066, 0.068, 0.064],
      ]),
      0x9a9a9a,
    ),
    k.prep(
      loft([
        [-0.39, 0.026, 0.05, 0.02],
        [-0.34, 0.042, 0.062, 0.04],
        [-0.28, 0.045, 0.05, 0.044],
      ]),
    ),
    k.prep(box(0.028, 0.075, 0.034, 0, -0.32, -0.07).rotateX(-0.12)),
  );
  const boot = k.merge(
    k.prep(
      loft([
        [-0.1, 0.07, 0.09, 0.1],
        [0.02, 0.066, 0.075, 0.09],
        [0.12, 0.08, 0.085, 0.1],
      ]),
    ),
    k.prep(
      loft([
        [-0.105, 0.072, 0.25, 0.09],
        [-0.06, 0.072, 0.245, 0.09],
        [-0.01, 0.055, 0.13, 0.08],
      ]),
      0xd0d0d0,
    ),
    k.fixed(
      loft([
        [-0.125, 0.078, 0.262, 0.105],
        [-0.095, 0.078, 0.262, 0.105],
      ]),
      0x16181a,
    ),
    k.prep(box(0.15, 0.03, 0.18, 0, 0.115, 0), 0xb8b0a0, 1, FEAT.LACES),
  );
  const ski = k.merge(
    k.prep(box(0.11, 0.03, 1.5, 0, -0.12, -0.05)),
    k.prep(box(0.11, 0.03, 0.2, 0, 0, 0).rotateX(0.55).translate(0, -0.075, -0.87)),
    k.fixed(box(0.114, 0.034, 0.16, 0, -0.12, -0.6), 0xffffff),
    k.fixed(box(0.114, 0.034, 0.08, 0, -0.12, -0.42), 0xb3281f),
    k.fixed(box(0.114, 0.034, 0.16, 0, -0.12, 0.52), 0x3a4a5a),
    k.fixed(box(0.09, 0.05, 0.3, 0, -0.095, -0.05), 0x30303a),
  );
  const pole = k.merge(
    k.prep(box(0.024, 1.1, 0.024, 0, -0.55, 0), 0xd0d4e0),
    k.fixed(box(0.044, 0.15, 0.044, 0, -0.01, 0), 0x20202a),
    k.fixed(box(0.1, 0.018, 0.1, 0, -1.02, 0), 0x20202a),
  );
  const scarf = k.merge(
    k.prep(
      loft([
        [0.47, 0.13, 0.09, 0.19],
        [0.54, 0.115, 0.1, 0.2, -0.006],
        [0.6, 0.09, 0.075, 0.15],
      ]),
    ),
    k.prep(box(0.05, 0.075, 0.02, 0.05, 0.5, -0.105).rotateZ(0.05), 0x909090, INST),
  );
  const lowBody = k.merge(
    k.prep(
      loft([
        [-0.17, 0.17, 0.12, 0.13],
        [0.08, 0.195, 0.19, 0.125],
        [0.4, 0.21, 0.14, 0.15],
        [0.58, 0.09, 0.08, 0.11],
      ]),
    ),
    k.prep(block([-0.1, 0.055, 0.06], [0.48, 0.065, 0.07]), 0xd0d0d0).translate(-0.25, 0, 0),
    k.prep(block([-0.1, 0.055, 0.06], [0.48, 0.065, 0.07]), 0xd0d0d0).translate(0.25, 0, 0),
  );
  const lowHead = k.merge(
    k.prep(
      loft([
        [0.0, 0.05, 0.085, 0.03],
        [0.1, 0.086, 0.106, 0.09],
        [0.24, 0.088, 0.1, 0.1],
      ]),
    ),
    k.prep(
      loft([
        [0.2, 0.1, 0.12, 0.12],
        [0.33, 0.05, 0.06, 0.08],
      ]),
      0xffffff,
      ACC,
    ),
    k.fixed(facet([-0.055, 0.17, -0.106], [0.055, 0.17, -0.106], [0.05, 0.145, -0.107], [-0.05, 0.145, -0.107]), 0x2a1c18),
  );
  const lowLeg = k.merge(k.prep(block([-0.86, 0.075, 0.085], [0.02, 0.095, 0.1])), k.fixed(box(0.14, 0.1, 0.3, 0, -0.87, -0.06), 0x16181a));
  const lowFull = k.merge(
    k.prep(
      loft([
        [0.85, 0.18, 0.13, 0.13],
        [1.1, 0.2, 0.18, 0.13],
        [1.4, 0.24, 0.13, 0.15],
        [1.54, 0.09, 0.08, 0.1],
      ]),
    ),
    k.prep(block([0, 0.075, 0.09], [0.88, 0.09, 0.1]), 0x606060).translate(-0.1, 0, 0),
    k.prep(block([0, 0.075, 0.09], [0.88, 0.09, 0.1]), 0x606060).translate(0.1, 0, 0),
    k.fixed(block([1.52, 0.08, 0.09], [1.74, 0.09, 0.1]), 0xb08a74),
    k.prep(block([1.72, 0.1, 0.12], [1.84, 0.06, 0.08]), 0x808080),
  );
  return {
    [PART.Pelvis]: k.prep(
      loft([
        [-0.16, 0.11, 0.1, 0.12],
        [-0.04, 0.172, 0.12, 0.14],
        [0.11, 0.175, 0.125, 0.135],
      ]),
    ),
    [PART.Torso]: torso(k),
    [PART.Scarf]: scarf,
    [PART.Head]: head(k),
    [PART.Beanie]: beanie(k),
    [PART.Helmet]: helmet(k),
    [PART.Fur]: fur(k),
    [PART.UArm]: k.merge(
      k.prep(
        loft([
          [-0.31, 0.062, 0.066, 0.066],
          [-0.12, 0.072, 0.078, 0.076],
          [0.02, 0.078, 0.086, 0.088],
          [0.07, 0.05, 0.06, 0.06],
        ]),
        0xffffff,
        3,
      ),
      ...band(
        k,
        [
          [-0.19, 0.075, 0.08, 0.078],
          [-0.135, 0.077, 0.083, 0.08],
        ],
        FEAT.STRIPE,
      ),
    ),
    [PART.FArm]: k.prep(
      loft([
        [-0.25, 0.066, 0.07, 0.066],
        [-0.2, 0.06, 0.064, 0.06],
        [0.03, 0.064, 0.068, 0.072],
      ]),
      0xe0e0e0,
      3,
    ),
    [PART.Glove]: glove,
    [PART.Thigh]: k.merge(
      k.prep(
        loft([
          [-0.44, 0.082, 0.092, 0.08],
          [-0.2, 0.092, 0.1, 0.105],
          [0.06, 0.1, 0.11, 0.12],
        ]),
      ),
      k.prep(facet([-0.05, -0.33, -0.098], [0.05, -0.33, -0.098], [0.046, -0.45, -0.094], [-0.046, -0.45, -0.094]), 0x605448, INST, FEAT.POCKETS),
    ),
    [PART.Shin]: k.merge(
      k.prep(
        loft([
          [-0.4, 0.1, 0.1, 0.112],
          [-0.33, 0.084, 0.086, 0.1],
          [-0.15, 0.09, 0.09, 0.105],
          [0.04, 0.082, 0.092, 0.082],
        ]),
        0xe0e0e0,
      ),
      ...band(
        k,
        [
          [-0.2, 0.09, 0.092, 0.107],
          [-0.14, 0.092, 0.094, 0.107],
        ],
        FEAT.STRIPE,
      ),
    ),
    [PART.Boot]: boot,
    [PART.Ski]: ski,
    [PART.Pole]: pole,
    [PART.LowBody]: lowBody,
    [PART.LowHead]: lowHead,
    [PART.LowLeg]: lowLeg,
    [PART.LowFull]: lowFull,
  };
}
