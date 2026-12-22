import { cone, ell, noise, ss } from "../character/sdf.mjs";
import { balls, body, SLOT } from "./kit.mjs";

const { back, flank, pale, face, leg, dark } = SLOT;
/** A dog has no antlers and its nose is as dark as its eyes, so those two colours are free. */
const strapping = SLOT.horn;
const pink = SLOT.nose;

const solids = [
  ["chest", ell([0, 0.468, -0.165], [0.094, 0.142, 0.155], 0.1), 0.04],
  ["chest", ell([0, 0.557, -0.15], [0.062, 0.056, 0.15], 0.05), 0.06],
  ["chest", ell([0, 0.482, -0.02], [0.098, 0.122, 0.17], -0.12), 0.06],
  ["hips", ell([0, 0.506, 0.13], [0.078, 0.09, 0.16], -0.06), 0.07],
  ["hips", ell([0, 0.522, 0.235], [0.078, 0.077, 0.102], 0.24), 0.05],
  ["neck", cone([0, 0.54, -0.225], [0, 0.63, -0.315], 0.094, 0.08), 0.07],
  ["neck", ell([0, 0.465, -0.275], [0.068, 0.1, 0.058], 0.35), 0.07],
  ["nape", cone([0, 0.625, -0.31], [0, 0.715, -0.378], 0.08, 0.068), 0.06],
  ["head", ell([0, 0.75, -0.418], [0.064, 0.057, 0.07], -0.1), 0.028],
  ["head", ell([0.04, 0.72, -0.422], [0.034, 0.042, 0.052], -0.2), 0.035],
  ["head", ell([-0.04, 0.72, -0.422], [0.034, 0.042, 0.052], -0.2), 0.035],
  ["head", cone([0, 0.719, -0.46], [0, 0.705, -0.562], 0.037, 0.0255), 0.026],
  ["head", cone([0, 0.733, -0.475], [0, 0.723, -0.56], 0.02, 0.0155), 0.018],
  ["jaw", cone([0, 0.692, -0.44], [0, 0.682, -0.54], 0.028, 0.0165), 0.012],
  ["tail", cone([0, 0.552, 0.31], [0, 0.475, 0.405], 0.021, 0.0265), 0.035],
  ["tailTip", cone([0, 0.475, 0.405], [0, 0.4, 0.465], 0.0265, 0.023), 0.02],
  ["tailTip", cone([0, 0.4, 0.465], [0, 0.34, 0.52], 0.023, 0.01), 0.025],
  ["fore", ell([0.06, 0.475, -0.2], [0.044, 0.11, 0.07], 0.28), 0.035],
  ["fore", cone([0.066, 0.42, -0.245], [0.07, 0.345, -0.18], 0.042, 0.033), 0.03],
  ["fore", ell([0.071, 0.345, -0.158], [0.017, 0.022, 0.018]), 0.02],
  ["shin", cone([0.071, 0.335, -0.18], [0.07, 0.15, -0.196], 0.029, 0.019), 0.02],
  ["shin", ell([0.07, 0.14, -0.196], [0.0195, 0.024, 0.0205]), 0.014],
  ["toe", cone([0.07, 0.13, -0.196], [0.07, 0.045, -0.208], 0.0165, 0.017), 0.012],
  ["toe", ell([0.07, 0.024, -0.226], [0.027, 0.023, 0.034]), 0.014],
  ["toe", ell([0.0785, 0.02, -0.25], [0.0115, 0.0185, 0.022]), 0.007],
  ["toe", ell([0.0615, 0.02, -0.25], [0.0115, 0.0185, 0.022]), 0.007],
  ["toe", ell([0.0925, 0.018, -0.236], [0.0095, 0.0165, 0.02]), 0.007],
  ["toe", ell([0.0475, 0.018, -0.236], [0.0095, 0.0165, 0.02]), 0.007],
  ["thigh", ell([0.056, 0.448, 0.222], [0.043, 0.118, 0.08], -0.25), 0.05],
  ["thigh", cone([0.058, 0.43, 0.215], [0.066, 0.335, 0.165], 0.058, 0.041), 0.035],
  ["hock", cone([0.066, 0.335, 0.172], [0.068, 0.18, 0.3], 0.04, 0.018), 0.03],
  ["hock", cone([0.066, 0.31, 0.235], [0.068, 0.165, 0.325], 0.014, 0.0095), 0.03],
  ["hock", ell([0.068, 0.158, 0.314], [0.015, 0.02, 0.019]), 0.014],
  ["heel", cone([0.068, 0.15, 0.31], [0.068, 0.045, 0.302], 0.0165, 0.0165), 0.012],
  ["heel", ell([0.068, 0.023, 0.284], [0.0255, 0.022, 0.034]), 0.014],
  ["heel", ell([0.0765, 0.019, 0.261], [0.011, 0.0175, 0.021]), 0.007],
  ["heel", ell([0.0595, 0.019, 0.261], [0.011, 0.0175, 0.021]), 0.007],
  ["heel", ell([0.0895, 0.017, 0.274], [0.009, 0.0155, 0.019]), 0.007],
  ["heel", ell([0.0465, 0.017, 0.274], [0.009, 0.0155, 0.019]), 0.007],
];

const EYE = [0.037, 0.744, -0.468];
function paintHead(x, y, z) {
  const wide = Math.abs(x);
  if (z < -0.548 && y > 0.705) return [face, dark, ss(-0.55, -0.56, z)];
  const lips = ss(0.006, 0.002, Math.abs(y - (0.694 + (z + 0.5) * 0.12))) * ss(-0.47, -0.49, z);
  if (lips > 0.1) return [pale, dark, lips * 0.8];
  const lid = Math.hypot((z - EYE[2]) * 0.7, y - EYE[1] + (z - EYE[2]) * 0.3);
  if (lid < 0.0165 && wide > 0.022) return [face, dark, ss(0.0165, 0.01, lid) * 0.9];
  const brow = ss(0.016, 0.005, Math.hypot(wide - 0.025, (z - EYE[2] - 0.002) * 0.6, y - EYE[1] - 0.0245));
  if (brow > 0.05) return [face, pale, brow * 0.6];
  const ruffle = noise(x * 60, y * 45, z * 60) * 0.006;
  const cheek = ss(0.728, 0.712, y + ruffle) * ss(-0.375, -0.4, z);
  const muzzle = ss(-0.478, -0.5, z) * ss(0.734, 0.722, y - wide * 0.25 + (z + 0.5) * -0.15);
  return [face, pale, Math.max(cheek, muzzle)];
}

function paint([x, y, z], [, ny]) {
  if (z < -0.385 + (y - 0.7) * 0.6 && y > 0.6) return paintHead(x, y, z);
  if (y < 0.036 && ny > -0.4 && (z < -0.264 || (z > 0.2 && z < 0.247))) return [pale, dark, 0.8];
  const ruffle = noise(x * 38, y * 24, z * 34) * 0.02 + noise(x * 85, y * 40, z * 80) * 0.01;
  if (z > 0.345 && y > 0.3 + (z < 0.4 ? 0.12 : 0)) {
    const tip = ss(0.4, 0.345, y + ruffle);
    if (tip > 0.03) return [back, pale, tip];
    return [flank, back, ss(-0.1, 0.5, ny + ruffle * 8)];
  }
  const low = z < 0 ? 0.36 : 0.335 + 0.12 * ss(0.24, 0.32, z);
  const breast = ss(0.085, 0.05, Math.abs(x)) * ss(0.32, 0.345, y) * ss(0.02, -0.02, z);
  const throat = ss(-0.285, -0.315, z + (y - 0.52) * 0.75 + ruffle) * ss(0.72, 0.62, y);
  const belly = ss(0.44, 0.35, y - ss(0, 0.2, z) * 0.055 + ruffle * 0.4) * ss(0.35, -0.35, ny);
  const light = Math.max(throat, belly, breast * ss(0.44, 0.4, y + ruffle));
  const limb = ss(low + 0.045, low - 0.03, y + ruffle) * (1 - breast);
  if (limb > 0) {
    const sock = ss(0.13, 0.085, y + ruffle);
    if (sock > 0.03) return [leg, pale, sock];
    return light > 0.5 ? [pale, leg, limb] : [flank, leg, limb];
  }
  if (light > 0.03) return [flank, pale, light];
  const hem = 0.515 + 0.035 * ss(-0.05, 0.2, z) + 0.06 * ss(-0.24, -0.34, z);
  return [flank, back, ss(hem - 0.022, hem + 0.022, y + ruffle * 1.6)];
}

const dog = body({ solids, lo: [-0.13, -0.01, -0.6], hi: [0.13, 0.83, 0.56], cell: 0.0068, paint, tris: 2300, err: 0.004 });

const unit = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((c) => c / l);
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Where a ray from inside the body leaves its skin. */
function skinAt(from, way) {
  const d = unit(way);
  let near = 0,
    out = 0.004;
  const at = (t) => from.map((c, k) => c + d[k] * t);
  while (dog.f(...at(out)) < 0 && out < 0.3) out += 0.004;
  near = out - 0.004;
  for (let i = 0; i < 12; i++) {
    const t = (near + out) / 2;
    if (dog.f(...at(t)) < 0) near = t;
    else out = t;
  }
  return at(out);
}
function normalAt([x, y, z]) {
  const e = 0.004,
    f = dog.f;
  return unit([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]);
}

/** Across a strap: [side, height over the coat, lean of the normal]. The far body gets a plain band, hidden under the tape near by. */
const TAPE = [
  [-1, -0.003, -1],
  [-0.8, 0.0075, 0],
  [0.8, 0.0075, 0],
  [1, -0.003, 1],
];
const FLAT = [
  [-0.8, 0.006, 0],
  [0.8, 0.006, 0],
];
/** Webbing that lies on the coat and bends with it. Each path is a row of rays: [from, way]. */
function webbing(paths, half, { part = 0, far = false } = {}) {
  const m = { pos: [], nor: [], idx: [] };
  const profile = far ? FLAT : TAPE;
  for (const path of paths) {
    const at = path.map(([from, way]) => skinAt(from, way));
    const first = m.pos.length / 3;
    at.forEach((q, i) => {
      const n = normalAt(q);
      const along = unit(at[Math.min(at.length - 1, i + 1)].map((c, k) => c - at[Math.max(0, i - 1)][k]));
      const side = unit(cross(along, n));
      for (const [s, h, lean] of profile) {
        const edge = q.map((c, k) => c + side[k] * s * half);
        const d = dog.f(...edge);
        m.pos.push(...edge.map((c, k) => c + n[k] * (h - d)));
        m.nor.push(...unit(n.map((c, k) => c + side[k] * lean)));
      }
      if (!i) return;
      const a = first + (i - 1) * profile.length,
        b = a + profile.length;
      for (let j = 0; j < profile.length - 1; j++) m.idx.push(a + j, a + j + 1, b + j, a + j + 1, b + j + 1, b + j);
    });
  }
  return { mesh: m, weights: dog.weights, paint: () => [strapping, strapping, 0], part, far };
}
const ring = (centre, tilt, n) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [centre, [Math.sin(a), Math.cos(a) * Math.cos(tilt), Math.cos(a) * Math.sin(tilt)]];
  });
const round = (s, rows) =>
  rows.map(([z, y, deg]) => [
    [0, y, z],
    [s * Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180), 0],
  ]);
const both = (rows) => [round(1, rows), round(-1, rows)];

const HARNESS = 5;
const TONGUE = 6;
const flanks = both([
  [-0.17, 0.46, 128],
  [-0.09, 0.47, 118],
  [0.0, 0.48, 100],
  [0.09, 0.5, 78],
  [0.17, 0.52, 58],
  [0.24, 0.53, 34],
  [0.295, 0.53, 10],
]);
const saltire = [1, -1].map((s) => [
  ...round(s, [
    [-0.215, 0.53, 40],
    [-0.15, 0.51, 26],
    [-0.08, 0.5, 9],
  ]),
  ...round(-s, [
    [-0.02, 0.5, 9],
    [0.06, 0.5, 32],
    [0.13, 0.51, 58],
  ]),
]);

const slab = (c, half, thick, lean, f) => {
  const cl = Math.cos(lean),
    sl = Math.sin(lean);
  return (x, y, z) => {
    const px = x - c[0],
      py = y - c[1],
      pz = z - c[2];
    const u = cl * px - sl * py,
      v = sl * px + cl * py;
    const cup = pz - f * u * u * 9;
    return Math.max(Math.abs(u) - half(v), Math.abs(cup) - thick, -v, v - 0.088) * 0.75;
  };
};
/** A thick triangle of skin and fur, its open side forward and a little out. */
const ear = (bone, s, up) => {
  const root = [bone, ell([s * 0.038, 0.782, -0.398], [0.023, 0.016, 0.015], 0, s * 0.35), 0.012];
  if (up) return [root, [bone, slab([s * 0.04, 0.782, -0.396], (v) => 0.0245 * Math.max(0, 1 - v / 0.088) ** 0.75 + 0.001, 0.0058, s * 0.17, 1), 0.012]];
  return [
    root,
    [bone, cone([s * 0.041, 0.785, -0.395], [s * 0.056, 0.82, -0.394], 0.0185, 0.0125), 0.012],
    [bone, ell([s * 0.067, 0.808, -0.415], [0.013, 0.007, 0.028], -0.75, s * -0.5), 0.012],
  ];
};
const oneEar = (bone, s, up, part) =>
  body({
    solids: ear(bone, s, up),
    lo: [s > 0 ? 0.008 : -0.11, 0.75, -0.46],
    hi: [s > 0 ? 0.11 : -0.008, 0.9, -0.36],
    cell: 0.0042,
    tris: up ? 70 : 90,
    err: 0.02,
    part,
    paint: ([x, y], [, , nz]) => (up && nz < -0.5 && y > 0.8 && Math.abs(Math.abs(x) - 0.046) < 0.013 ? [pale, pink, 0.35] : [face, back, ss(0.775, 0.81, y)]),
  });

const eyeAt = [1, -1].map((s) => skinAt([s * 0.015, EYE[1], -0.44], [s * 0.72, 0.02, -0.7]).map((c, k) => c - [s * 0.72, 0, -0.7][k] * 0.006));
const eyes = {
  ...balls({ at: eyeAt, radius: [0.0085, 0.0085, 0.0105], bone: "head", slot: dark, nu: 8, nv: 6, far: false }),
  paint: ([x, y, z], [nx, ny, nz]) => (Math.abs(ny) < 0.3 && Math.abs(nx) * 0.72 - nz * 0.7 > 0.88 ? [dark, dark, 0] : [dark, leg, 0.27]),
};

export default {
  reach: 1.0,
  shade: 0.05,
  joints: {
    hips: [0, 0.525, 0.2],
    chest: [0, 0.525, 0.02],
    neck: [0, 0.545, -0.22],
    nape: [0, 0.625, -0.315],
    head: [0, 0.715, -0.385],
    jaw: [0, 0.7, -0.44],
    ear: [0.038, 0.782, -0.396],
    tail: [0, 0.548, 0.315],
    tailTip: [0, 0.475, 0.405],
    fore: [0.062, 0.5, -0.2],
    shin: [0.07, 0.34, -0.175],
    toe: [0.07, 0.14, -0.196],
    thigh: [0.058, 0.485, 0.225],
    hock: [0.066, 0.335, 0.165],
    heel: [0.068, 0.16, 0.312],
  },
  preview: [
    [0.2, 0.2, 0.22],
    [0.45, 0.42, 0.4],
    [0.85, 0.82, 0.78],
    [0.25, 0.24, 0.25],
    [0.6, 0.5, 0.4],
    [0.05, 0.05, 0.05],
    [0.7, 0.15, 0.15],
    [0.75, 0.4, 0.4],
  ],
  levels: [
    { keep: 1, err: 1 },
    { keep: 0.24, err: 6 },
  ],
  pieces: [
    dog,
    oneEar("earL", -1, true, 1),
    oneEar("earR", 1, true, 2),
    oneEar("earL", -1, false, 3),
    oneEar("earR", 1, false, 4),
    eyes,
    balls({ at: [[0, 0.7195, -0.58]], radius: [0.0165, 0.013, 0.0105], bone: "head", slot: dark, nu: 7, nv: 4 }),
    { ...balls({ at: [[0, 0.692, -0.525]], radius: [0.0115, 0.0035, 0.05], bone: "jaw", slot: pink, nu: 6, nv: 5, far: false }), part: TONGUE },
    webbing([ring([0, 0.655, -0.335], 0.8, 12)], 0.009),
    webbing([ring([0, 0.545, -0.235], 0.62, 18), ...flanks], 0.0125, { part: HARNESS }),
    webbing([ring([0, 0.545, -0.235], 0.62, 10), ...flanks.map((f) => f.filter((_, i) => i % 2 === 0))], 0.0125, { part: HARNESS, far: true }),
    webbing(
      [
        ...saltire,
        round(1, [
          [-0.31, 0.5, 180],
          [-0.24, 0.47, 180],
          [-0.17, 0.45, 180],
          [-0.12, 0.45, 180],
        ]),
      ],
      0.0125,
      { part: HARNESS },
    ),
  ],
};
