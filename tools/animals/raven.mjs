import { cone, ell, noise, ss } from "../character/sdf.mjs";
import { arm, eyes, feet, tail, wings } from "./bird/parts.mjs";
import { body, SLOT, sweep } from "./kit.mjs";

const { back, flank, pale, face, dark, horn } = SLOT;

const hackle = (x, y, z, l) => ["nape", cone([x, y, z], [x * 1.1, y - l, z - l * 0.12], 0.016, 0.003), 0.02];
const solids = [
  ["chest", ell([0, 0.187, -0.055], [0.066, 0.07, 0.105], 0.42), 0.03],
  ["hips", ell([0, 0.17, 0.035], [0.06, 0.06, 0.115], 0.25), 0.05],
  ["hips", ell([0, 0.152, 0.115], [0.036, 0.032, 0.07], 0.1), 0.04],
  ["neck", ell([0, 0.235, -0.115], [0.052, 0.06, 0.055], 0.5), 0.05],
  ["nape", ell([0, 0.272, -0.14], [0.044, 0.045, 0.045]), 0.04],
  hackle(0, 0.262, -0.176, 0.062),
  hackle(0.018, 0.262, -0.168, 0.052),
  hackle(-0.018, 0.262, -0.168, 0.052),
  hackle(0.012, 0.246, -0.166, 0.06),
  hackle(-0.012, 0.246, -0.166, 0.06),
  ["head", ell([0, 0.308, -0.163], [0.035, 0.034, 0.046], 0.05), 0.03],
  ["head", ell([0, 0.306, -0.197], [0.021, 0.022, 0.026], -0.1), 0.025],
  ["thigh", ell([0.036, 0.125, 0.012], [0.024, 0.045, 0.034], -0.2), 0.03],
  ["thigh", cone([0.037, 0.105, 0.018], [0.038, 0.075, 0.032], 0.017, 0.009), 0.02],
];

const sheen = (x, y, z) => 0.5 + 0.5 * noise(x * 40, y * 40, z * 26);
function paint([x, y, z], [, ny]) {
  if (z < -0.12 && y > 0.255) return [face, flank, 0.25 * sheen(x, y, z)];
  if (z < -0.08) return [back, pale, ss(0.3, 1, sheen(x * 1.6, y * 1.6, z)) * 0.8];
  return [back, flank, ss(-0.2, 0.8, ny) * sheen(x, y, z)];
}

const vane = (c, _g, q) => [back, flank, (q < 0 ? 0.65 : 0.15) * (1 - c * 0.4)];
const bill = {
  upper: [
    [0, 0.311, -0.195, 0.0175],
    [0, 0.3125, -0.222, 0.0155],
    [0, 0.31, -0.246, 0.012],
    [0, 0.3035, -0.265, 0.007],
    [0, 0.294, -0.275, 0.0015],
  ],
  lower: [
    [0, 0.296, -0.195, 0.012],
    [0, 0.2965, -0.225, 0.0095],
    [0, 0.2955, -0.256, 0.003],
  ],
};

const ARM = {
  shoulder: [0.044, 0.214, -0.075],
  tilt: 0.3,
  wrist: [0.275, -0.035],
};

export default {
  reach: 0.9,
  shade: 0.03,
  joints: {
    ...arm(ARM),
    hips: [0, 0.165, 0.03],
    chest: [0, 0.18, -0.02],
    neck: [0, 0.215, -0.09],
    nape: [0, 0.255, -0.13],
    head: [0, 0.29, -0.15],
    jaw: [0, 0.3, -0.19],
    tail: [0, 0.152, 0.125],
    tailTip: [0, 0.14, 0.24],
    thigh: [0.036, 0.145, 0.008],
    hock: [0.038, 0.075, 0.032],
    heel: [0.038, 0.012, 0.004],
  },
  preview: [
    [0.06, 0.06, 0.08],
    [0.12, 0.13, 0.18],
    [0.2, 0.2, 0.25],
    [0.05, 0.05, 0.06],
    [0.05, 0.05, 0.05],
    [0.02, 0.02, 0.02],
    [0.06, 0.06, 0.07],
    [0.1, 0.08, 0.07],
  ],
  levels: [
    { keep: 1, err: 1 },
    { keep: 0.25, err: 6 },
  ],
  pieces: [
    body({ solids, lo: [-0.1, 0.055, -0.24], hi: [0.1, 0.36, 0.2], cell: 0.0055, paint, tris: 560, err: 0.012 }),
    sweep({ paths: [bill.upper], sides: 6, bone: "head", flat: 0.62, paint: () => [horn, flank, 0.15] }),
    sweep({ paths: [bill.lower], sides: 5, bone: "jaw", flat: 0.8, paint: () => [horn, dark, 0.3], far: false }),
    eyes([0.0315, 0.3155, -0.182], 0.0062, SLOT.nose),
    ...feet({
      at: [0.038, 0.01, 0.004],
      toes: 0.04,
      back: 0.032,
      r: 0.0045,
      shank: [
        [0.038, 0.085, 0.029, 0.0075],
        [0.038, 0.072, 0.031, 0.0062],
        [0.038, 0.012, 0.004, 0.0055],
      ],
    }),
    ...wings({
      ...ARM,
      span: 0.62,
      chord: 0.24,
      nose: 0.016,
      camber: 0.022,
      hand: 0.12,
      stack: 0.004,
      sleeve: [
        [0, 0.13, 0.017],
        [0.35, 0.14, 0.015],
        [0.75, 0.13, 0.013],
        [1, 0.12, 0.012],
        [1.5, 0.1, 0.008],
        [2, 0.07, 0.004],
      ],
      primaries: {
        count: 9,
        from: 14,
        to: 80,
        hand: 0.12,
        lengths: [0.215, 0.235, 0.275, 0.325, 0.27],
        width: [0.062, 0.034],
        round: 0.3,
        cuts: [0, 0.4, 0.8, 1],
      },
      secondaries: { count: 7, from: 93, to: 84, lengths: [0.2, 0.225], width: 0.066, cuts: [0, 0.55, 1] },
      paint: {
        primary: vane,
        secondary: vane,
        sleeve: (_t, j) => (j === 1 || j === 0 ? [back, flank, 0.55] : j === 2 ? [back, flank, 0.15] : [flank, back, 0.4]),
      },
      far: {
        sleeve: [
          [0, 0.13, 0.017],
          [1, 0.12, 0.012],
          [2, 0.07, 0.003],
        ],
        primaries: { count: 5, from: 14, to: 78, lengths: [0.22, 0.27, 0.325, 0.285], width: [0.09, 0.05], round: 0.2, cuts: [0, 0.75, 1] },
        secondaries: { count: 2, start: 0.25, from: 92, to: 86, lengths: [0.2, 0.225], width: 0.17, cuts: [0, 1] },
      },
    }),
    ...tail({
      root: [0, 0.158, 0.115],
      tilt: 0.1,
      count: 9,
      spread: 46,
      lengths: [0.225, 0.135],
      shape: 1,
      width: 0.052,
      stack: 0.003,
      arch: 0.5,
      cuts: [0, 0.5, 0.86, 1],
      round: 0.4,
      paint: vane,
      far: { count: 3, width: 0.11, cuts: [0, 1], round: 0.3, spread: 34 },
    }),
  ],
};
