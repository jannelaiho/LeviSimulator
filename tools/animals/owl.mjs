import { cone, ell, noise, ss } from "../character/sdf.mjs";
import { arm, both, discs, feet, tail, wings } from "./bird/parts.mjs";
import { balls, body, SLOT, sweep } from "./kit.mjs";

const { back, flank, pale, face, leg, dark, horn, nose: iris } = SLOT;

const solids = [
  ["chest", ell([0, 0.265, -0.012], [0.112, 0.125, 0.098], -0.12), 0.05],
  ["hips", ell([0, 0.165, 0.015], [0.1, 0.13, 0.09], -0.18), 0.08],
  ["hips", ell([0, 0.07, 0.05], [0.06, 0.075, 0.05], -0.3), 0.06],
  ["neck", ell([0, 0.36, -0.005], [0.097, 0.075, 0.085]), 0.06],
  ["nape", ell([0, 0.41, 0.0], [0.1, 0.06, 0.084]), 0.045],
  ["head", ell([0, 0.478, 0.006], [0.123, 0.102, 0.094]), 0.03],
  ["thigh", ell([0.045, 0.085, -0.024], [0.04, 0.062, 0.042], 0.15), 0.04],
  ["hock", cone([0.045, 0.055, -0.026], [0.045, 0.022, -0.022], 0.028, 0.022), 0.025],
];

function paint([x, y, z]) {
  const streak = noise(x * 52, y * 11, z * 52);
  const behind = ss(-0.03, 0.03, z);
  if (y > 0.4 || behind > 0.5) return [back, flank, 0.25 + 0.4 * ss(-0.3, 0.5, streak)];
  if (y < 0.1) return [flank, pale, 0.5];
  return streak > 0.1 ? [flank, back, ss(0.1, 0.45, streak) * 0.6] : [flank, pale, ss(0.1, -0.4, streak) * 0.45];
}
const bars = (c) => Math.round(c * 7) % 2;
const vane = (c, g) => [back, pale, bars(c) ? 0.05 : 0.38 + (g > 0.4 && c < 0.45 ? 0.2 : 0)];
const RINGS = [
  [0, () => [face, dark, 0.8]],
  [0.24, () => [face, dark, 0.35]],
  [0.4, () => [face, pale, 0.45]],
  [0.52, () => [face, dark, 0.3]],
  [0.64, () => [face, pale, 0.5]],
  [0.77, () => [face, dark, 0.28]],
  [0.89, () => [face, pale, 0.45]],
  [1, () => [dark, back, 0.35]],
  [1.14, () => [back, flank, 0.3]],
];

const ARM = {
  shoulder: [0.075, 0.335, 0.0],
  tilt: 1.15,
  wrist: [0.345, -0.02],
};

export default {
  reach: 1.0,
  shade: 0.045,
  joints: {
    ...arm(ARM),
    hips: [0, 0.2, 0.012],
    chest: [0, 0.25, 0.005],
    neck: [0, 0.345, 0.0],
    nape: [0, 0.39, 0.0],
    head: [0, 0.43, 0.0],
    jaw: [0, 0.42, -0.09],
    tail: [0, 0.095, 0.075],
    tailTip: [0, -0.01, 0.1],
    thigh: [0.045, 0.11, -0.02],
    hock: [0.045, 0.06, -0.02],
    heel: [0.045, 0.018, -0.022],
  },
  preview: [
    [0.4, 0.37, 0.33],
    [0.56, 0.53, 0.48],
    [0.8, 0.78, 0.73],
    [0.6, 0.57, 0.52],
    [0.6, 0.56, 0.5],
    [0.07, 0.06, 0.06],
    [0.75, 0.68, 0.35],
    [0.85, 0.7, 0.15],
  ],
  levels: [
    { keep: 1, err: 1 },
    { keep: 0.22, err: 6 },
  ],
  pieces: [
    body({ solids, lo: [-0.14, 0.0, -0.13], hi: [0.14, 0.59, 0.13], cell: 0.0085, paint, tris: 560, err: 0.01 }),
    ...discs({ at: [0.045, 0.476, -0.103], rx: 0.062, ry: 0.078, dome: 0.042, turn: 0.34, rings: RINGS, segments: 10, far: false }),
    ...discs({
      at: [0.045, 0.476, -0.103],
      rx: 0.062,
      ry: 0.078,
      dome: 0.042,
      turn: 0.34,
      rings: [RINGS[1], RINGS[4], RINGS[8]].map(([k, p], i) => [i ? k : 0, p]),
      segments: 7,
      near: false,
    }),
    // a black chin between two white whiskers
    balls({ at: [[0, 0.41, -0.09]], radius: [0.012, 0.018, 0.01], bone: "head", slot: dark, nu: 6, nv: 4 }),
    ...both((_, side) =>
      sweep({
        paths: [
          [
            [side * 0.006, 0.426, -0.106, 0.004],
            [side * 0.02, 0.414, -0.096, 0.0085],
            [side * 0.036, 0.404, -0.085, 0.0075],
            [side * 0.048, 0.398, -0.076, 0.002],
          ],
        ],
        sides: 5,
        bone: "head",
        paint: () => [pale, face, 0.35],
        far: false,
      }),
    ),
    // pale brows that meet over the bill
    ...both((_, side) =>
      sweep({
        paths: [
          [
            [side * 0.012, 0.437, -0.114, 0.004],
            [side * 0.0115, 0.468, -0.118, 0.0065],
            [side * 0.018, 0.5, -0.11, 0.0065],
            [side * 0.03, 0.525, -0.095, 0.002],
          ],
        ],
        sides: 4,
        bone: "head",
        paint: () => [pale, face, 0.1],
        far: false,
      }),
    ),
    balls({
      at: [
        [0.0415, 0.479, -0.103],
        [-0.0415, 0.479, -0.103],
      ],
      radius: [0.0115, 0.0115, 0.005],
      bone: "head",
      slot: iris,
      nu: 8,
      nv: 4,
    }),
    balls({
      at: [
        [0.0405, 0.479, -0.1065],
        [-0.0405, 0.479, -0.1065],
      ],
      radius: [0.0058, 0.0058, 0.0028],
      bone: "head",
      slot: dark,
      nu: 6,
      nv: 4,
    }),
    sweep({
      paths: [
        [
          [0, 0.468, -0.108, 0.0065],
          [0, 0.458, -0.12, 0.0078],
          [0, 0.442, -0.125, 0.006],
          [0, 0.43, -0.121, 0.001],
        ],
      ],
      sides: 5,
      bone: "head",
      flat: 0.8,
      paint: () => [horn, dark, 0.1],
    }),
    ...feet({ at: [0.045, 0.014, -0.022], toes: 0.032, back: 0.02, r: 0.0085, splay: 0.5, slot: leg }),
    ...wings({
      ...ARM,
      span: 0.64,
      chord: 0.3,
      nose: 0.018,
      camber: 0.075,
      hand: 0.13,
      stack: 0.0045,
      sleeve: [
        [0, 0.17, 0.02],
        [0.35, 0.18, 0.018],
        [0.75, 0.17, 0.016],
        [1, 0.16, 0.014],
        [1.5, 0.13, 0.009],
        [2, 0.085, 0.004],
      ],
      primaries: {
        count: 9,
        from: 14,
        to: 82,
        hand: 0.13,
        lengths: [0.265, 0.275, 0.29, 0.285, 0.215],
        width: [0.076, 0.05],
        round: 0.62,
        cuts: [0, 0.43, 0.57, 0.71, 0.86, 1],
      },
      secondaries: { count: 6, from: 94, to: 86, lengths: [0.26, 0.268], width: 0.086, cuts: [0, 0.71, 0.86, 1] },
      paint: {
        primary: vane,
        secondary: vane,
        under: (c) => [flank, pale, bars(c) ? 0.1 : 0.65],
        sleeve: (t, j) => (j > 2 ? [flank, pale, 0.6] : j === 2 ? [back, pale, 0.3] : [back, dark, t > 0.8 ? 0.3 : 0.05]),
      },
      far: {
        sleeve: [
          [0, 0.17, 0.02],
          [1, 0.16, 0.014],
          [2, 0.085, 0.003],
        ],
        primaries: { count: 5, from: 14, to: 80, lengths: [0.265, 0.282, 0.285, 0.23], width: [0.11, 0.075], round: 0.5, cuts: [0, 0.8, 1] },
        secondaries: { count: 2, start: 0.25, from: 92, to: 88, lengths: [0.26, 0.268], width: 0.21, cuts: [0, 1] },
      },
    }),
    ...tail({
      root: [0, 0.105, 0.07],
      tilt: 1.32,
      count: 7,
      spread: 38,
      lengths: [0.235, 0.205],
      width: 0.062,
      stack: 0.003,
      arch: 0.6,
      cuts: [0, 0.43, 0.57, 0.71, 0.86, 1],
      round: 0.7,
      paint: vane,
      far: { count: 3, width: 0.13, cuts: [0, 1], round: 0.9, spread: 24 },
    }),
  ],
};
