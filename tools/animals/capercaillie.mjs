import { cone, ell, noise, ss } from "../character/sdf.mjs";
import { arm, both, eyes, farFoot, tail, wings } from "./bird/parts.mjs";
import { balls, body, SLOT, sweep } from "./kit.mjs";

const { back, flank: brown, pale, face: green, leg, dark, horn, nose: red } = SLOT;

const tuft = (x, z, l) => ["head", cone([x, 0.418, z], [x * 1.2, 0.418 - l, z + 0.012], 0.013, 0.003), 0.014];
const solids = [
  ["chest", ell([0, 0.262, -0.1], [0.108, 0.112, 0.135], 0.5), 0.05],
  ["hips", ell([0, 0.235, 0.045], [0.104, 0.1, 0.17], 0.28), 0.08],
  ["hips", ell([0, 0.212, 0.175], [0.062, 0.05, 0.095], 0.15), 0.07],
  ["neck", cone([0, 0.3, -0.155], [0, 0.375, -0.205], 0.074, 0.05), 0.06],
  ["nape", cone([0, 0.37, -0.2], [0, 0.43, -0.222], 0.047, 0.04), 0.04],
  ["head", ell([0, 0.457, -0.238], [0.037, 0.036, 0.05], 0.06), 0.03],
  tuft(0, -0.262, 0.056),
  tuft(0.012, -0.25, 0.044),
  tuft(-0.012, -0.25, 0.044),
  ["thigh", ell([0.05, 0.155, 0.02], [0.044, 0.07, 0.062], -0.15), 0.05],
  ["hock", cone([0.055, 0.115, 0.04], [0.057, 0.034, 0.0], 0.026, 0.0165), 0.025],
];

function paint([x, y, z], [, ny]) {
  const r = noise(x * 34, y * 34, z * 20) * 0.012;
  if (y > 0.33) return [back, dark, ss(-0.245, -0.262, z) * 0.9 + ss(0.436, 0.42, y) * ss(-0.225, -0.24, z) * 0.6];
  const breast = ss(-0.105, -0.15, z + r) * ss(0.345, 0.32, y + r) * ss(0.2, 0.225, y);
  if (breast > 0.03) return [back, green, breast];
  if (y < 0.14) return [leg, dark, ss(0.05, 0.02, y) * 0.3];
  const under = ss(0.23, 0.19, y + r) * ss(0.2, -0.3, ny);
  if (under > 0.05) return [back, dark, under * (z > 0.13 && r > 0.003 ? 0.3 : 0.9)];
  return [back, brown, ss(0.1, 0.5, ny) * ss(-0.1, -0.02, z + r) * 0.65];
}
const wingFeather = (c, g, q) => [brown, dark, 0.25 + 0.45 * c * g + (q > 0 ? 0.2 : 0)];

const ARM = {
  shoulder: [0.066, 0.312, -0.09],
  tilt: 0.33,
  wrist: [0.25, -0.036],
};

export default {
  reach: 1.05,
  shade: 0.045,
  joints: {
    ...arm(ARM),
    hips: [0, 0.225, 0.045],
    chest: [0, 0.245, -0.03],
    neck: [0, 0.29, -0.14],
    nape: [0, 0.37, -0.2],
    head: [0, 0.428, -0.224],
    jaw: [0, 0.447, -0.27],
    tail: [0, 0.215, 0.205],
    tailTip: [0, 0.195, 0.32],
    thigh: [0.05, 0.19, 0.012],
    hock: [0.055, 0.105, 0.045],
    heel: [0.057, 0.032, 0.0],
  },
  preview: [
    [0.22, 0.23, 0.26],
    [0.3, 0.2, 0.13],
    [0.8, 0.78, 0.72],
    [0.08, 0.25, 0.2],
    [0.35, 0.33, 0.31],
    [0.05, 0.05, 0.05],
    [0.8, 0.76, 0.62],
    [0.75, 0.1, 0.08],
  ],
  levels: [
    { keep: 1, err: 1 },
    { keep: 0.24, err: 6 },
  ],
  pieces: [
    body({ solids, lo: [-0.14, 0.015, -0.31], hi: [0.14, 0.51, 0.29], cell: 0.0085, paint, tris: 640, err: 0.01 }),
    sweep({
      paths: [
        [
          [0, 0.459, -0.277, 0.0165],
          [0, 0.4605, -0.296, 0.0145],
          [0, 0.455, -0.314, 0.0095],
          [0, 0.444, -0.324, 0.002],
        ],
      ],
      sides: 6,
      bone: "head",
      flat: 0.68,
      paint: (p) => [horn, dark, p[2] > -0.28 ? 0.25 : 0.05],
    }),
    sweep({
      paths: [
        [
          [0, 0.446, -0.275, 0.011],
          [0, 0.4435, -0.296, 0.009],
          [0, 0.444, -0.311, 0.003],
        ],
      ],
      sides: 5,
      bone: "jaw",
      flat: 0.8,
      paint: () => [horn, dark, 0.2],
      far: false,
    }),
    eyes([0.0325, 0.4625, -0.255], 0.0065),
    balls({
      at: [
        [0.0295, 0.4775, -0.25],
        [-0.0295, 0.4775, -0.25],
      ],
      radius: [0.009, 0.0062, 0.0175],
      bone: "head",
      slot: red,
      nu: 7,
      nv: 4,
    }),
    ...both((S, side) =>
      sweep({
        paths: [-0.42, 0.02, 0.42, Math.PI].map((a, i) => {
          const l = i === 3 ? 0.032 : 0.058;
          return [
            [side * 0.057, 0.032, 0, 0.0135],
            [side * (0.057 + Math.sin(a) * l * 0.6), 0.0095, -Math.cos(a) * l * 0.6, 0.0085],
            [side * (0.057 + Math.sin(a) * l), 0.006, -Math.cos(a) * l, 0.0058],
            [side * (0.057 + Math.sin(a) * (l + 0.014)), 0.0012, -Math.cos(a) * (l + 0.014), 0.001],
          ];
        }),
        sides: 4,
        bone: `heel${S}`,
        paint: (p) => (Math.hypot(p[0] - side * 0.057, p[2]) > 0.062 ? [dark, dark, 0] : [leg, dark, 0.35]),
        far: false,
      }),
    ),
    ...both((S, side) => farFoot({ S, side, at: [0.057, 0.03, 0], toes: 0.066, back: 0.04, r: 0.008, splay: 0.42, slot: leg })),
    ...wings({
      ...ARM,
      span: 0.58,
      chord: 0.25,
      nose: 0.018,
      camber: 0.045,
      hand: 0.11,
      stack: 0.004,
      sleeve: [
        [0, 0.15, 0.022],
        [0.4, 0.155, 0.02],
        [1, 0.135, 0.015],
        [1.5, 0.11, 0.01],
        [2, 0.075, 0.004],
      ],
      primaries: {
        count: 9,
        from: 16,
        to: 80,
        hand: 0.11,
        lengths: [0.205, 0.235, 0.275, 0.295, 0.235],
        width: [0.064, 0.038],
        round: 0.3,
        cuts: [0, 0.45, 0.82, 1],
      },
      secondaries: { count: 6, from: 94, to: 86, lengths: [0.205, 0.215], width: 0.07, cuts: [0, 0.55, 1] },
      paint: {
        primary: wingFeather,
        secondary: (c, t, q) => wingFeather(c, t * 0.4, q),
        under: (c) => [dark, pale, 0.35 * (1 - c)],
        // the white lining that shows as a flash when it opens its wings
        sleeve: (t, j, _s) => (j === 4 ? [pale, brown, 0.1] : [brown, dark, j === 2 ? 0.28 : 0.08 + 0.1 * (t % 0.8)]),
      },
      far: {
        sleeve: [
          [0, 0.15, 0.022],
          [1, 0.135, 0.015],
          [2, 0.075, 0.003],
        ],
        primaries: { count: 5, from: 16, to: 78, lengths: [0.21, 0.255, 0.29, 0.25], width: [0.09, 0.055], round: 0.25, cuts: [0, 0.78, 1] },
        secondaries: { count: 2, start: 0.25, from: 92, to: 88, lengths: [0.205, 0.215], width: 0.165, cuts: [0, 1] },
      },
    }),
    ...tail({
      root: [0, 0.225, 0.19],
      tilt: 0.16,
      count: 13,
      spread: 78,
      lengths: [0.285, 0.225],
      shape: 1.6,
      width: 0.068,
      stack: 0.0035,
      arch: 0.15,
      cuts: [0, 0.5, 0.57, 0.64, 0.92, 1],
      round: 0.72,
      // black, with a broken band of white flecks
      paint: (c, g, q) => [dark, pale, c > 0.55 && c < 0.6 ? (Math.round(g * 6) % 2 === 0 && q > 0 ? 0.65 : 0.12) : 0],
      far: { count: 6, width: 0.15, cuts: [0, 1], round: 0.95, spread: 66 },
    }),
  ],
};
