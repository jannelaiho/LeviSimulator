import { cone, ell, noise, ss } from "../character/sdf.mjs";
import { arm, both, eyes, tail, wings } from "./bird/parts.mjs";
import { balls, body, SLOT, sweep } from "./kit.mjs";

const { back, flank, pale, face, leg, dark, horn, nose } = SLOT;

const solids = [
  ["chest", ell([0, 0.112, -0.042], [0.079, 0.072, 0.078], 0.3), 0.03],
  ["hips", ell([0, 0.108, 0.026], [0.084, 0.076, 0.09], 0.05), 0.05],
  ["hips", ell([0, 0.112, 0.1], [0.046, 0.036, 0.052], -0.15), 0.05],
  ["neck", ell([0, 0.152, -0.082], [0.043, 0.042, 0.042], 0.45), 0.045],
  ["nape", ell([0, 0.176, -0.1], [0.032, 0.03, 0.032]), 0.03],
  ["head", ell([0, 0.2, -0.114], [0.0285, 0.0275, 0.033], 0.05), 0.02],
  ["thigh", ell([0.034, 0.062, 0.012], [0.024, 0.034, 0.03]), 0.03],
  ["hock", cone([0.035, 0.05, 0.016], [0.036, 0.018, 0.0], 0.014, 0.0125), 0.015],
  ["heel", ell([0.036, 0.012, -0.018], [0.0165, 0.0125, 0.034]), 0.012],
  ["heel", ell([0.048, 0.009, -0.034], [0.008, 0.009, 0.018], 0, 0, -0.4), 0.008],
  ["heel", ell([0.024, 0.009, -0.034], [0.008, 0.009, 0.018], 0, 0, 0.4), 0.008],
];

function paint([x, y, z], [, ny]) {
  if (y < 0.05) return [leg, back, ss(0.03, 0.05, y)];
  return [back, flank, ss(0.35, -0.5, ny) * 0.7 + 0.25 * Math.max(0, noise(x * 60, y * 60, z * 34))];
}
const quill = (c, g, q) => [pale, dark, q < 0 && g > 0.35 ? 0.4 * (1 - c) : 0.04];

const ARM = {
  shoulder: [0.044, 0.142, -0.06],
  tilt: 0.16,
  wrist: [0.139, -0.024],
};

export default {
  reach: 0.6,
  shade: 0.025,
  joints: {
    ...arm(ARM),
    hips: [0, 0.1, 0.02],
    chest: [0, 0.11, -0.015],
    neck: [0, 0.14, -0.066],
    nape: [0, 0.166, -0.094],
    head: [0, 0.186, -0.104],
    jaw: [0, 0.2, -0.145],
    tail: [0, 0.112, 0.115],
    tailTip: [0, 0.112, 0.165],
    thigh: [0.034, 0.075, 0.008],
    hock: [0.035, 0.044, 0.018],
    heel: [0.036, 0.017, 0.0],
  },
  preview: [
    [0.9, 0.9, 0.9],
    [0.8, 0.8, 0.8],
    [0.95, 0.95, 0.95],
    [0.05, 0.05, 0.05],
    [0.85, 0.85, 0.85],
    [0.05, 0.05, 0.05],
    [0.1, 0.1, 0.1],
    [0.7, 0.1, 0.1],
  ],
  levels: [
    { keep: 1, err: 1 },
    { keep: 0.24, err: 8 },
  ],
  pieces: [
    body({ solids, lo: [-0.095, -0.004, -0.17], hi: [0.095, 0.25, 0.17], cell: 0.0044, paint, tris: 520, err: 0.012 }),
    sweep({
      paths: [
        [
          [0, 0.1965, -0.143, 0.0075],
          [0, 0.1965, -0.1505, 0.006],
          [0, 0.1935, -0.157, 0.0032],
          [0, 0.1905, -0.1595, 0.0008],
        ],
      ],
      sides: 5,
      bone: "head",
      flat: 0.75,
      paint: () => [horn, dark, 0.2],
    }),
    eyes([0.0252, 0.2045, -0.124], 0.0052),
    // the cock's black line from the bill to the eye; a hen's coat has it white
    balls({
      at: [
        [0.0182, 0.2015, -0.1335],
        [-0.0182, 0.2015, -0.1335],
      ],
      radius: [0.0058, 0.0036, 0.0115],
      bone: "head",
      slot: face,
      nu: 6,
      nv: 3,
    }),
    balls({
      at: [
        [0.0222, 0.214, -0.121],
        [-0.0222, 0.214, -0.121],
      ],
      radius: [0.0048, 0.0028, 0.0085],
      bone: "head",
      slot: nose,
      nu: 6,
      nv: 3,
      far: false,
    }),
    ...both((S, side) =>
      sweep({
        paths: [-0.4, 0, 0.4].map((a) => [
          [side * (0.036 + Math.sin(a) * 0.04), 0.008, -0.014 - Math.cos(a) * 0.036, 0.0024],
          [side * (0.036 + Math.sin(a) * 0.052), 0.002, -0.014 - Math.cos(a) * 0.047, 0.0007],
        ]),
        sides: 3,
        bone: `heel${S}`,
        paint: () => [dark, dark, 0],
        far: false,
      }),
    ),
    ...wings({
      ...ARM,
      span: 0.32,
      chord: 0.13,
      nose: 0.009,
      camber: 0.03,
      hand: 0.06,
      stack: 0.0022,
      sleeve: [
        [0, 0.085, 0.012],
        [0.5, 0.085, 0.01],
        [1, 0.075, 0.008],
        [2, 0.045, 0.003],
      ],
      primaries: {
        count: 8,
        from: 16,
        to: 82,
        hand: 0.06,
        lengths: [0.112, 0.125, 0.148, 0.158, 0.13],
        width: [0.038, 0.024],
        round: 0.35,
        cuts: [0, 0.6, 0.88, 1],
      },
      secondaries: { count: 5, from: 94, to: 86, lengths: [0.112, 0.118], width: 0.052, cuts: [0, 1] },
      paint: {
        primary: quill,
        secondary: () => [pale, flank, 0.1],
        under: () => [pale, flank, 0.45],
        sleeve: (_t, j) => [back, flank, j > 2 ? 0.6 : 0.1],
      },
      far: {
        sleeve: [
          [0, 0.085, 0.012],
          [1, 0.075, 0.008],
          [2, 0.045, 0.002],
        ],
        primaries: { count: 4, from: 16, to: 78, lengths: [0.115, 0.145, 0.155, 0.135], width: [0.06, 0.036], round: 0.2, cuts: [0, 0.8, 1] },
        secondaries: { count: 1, start: 0.5, from: 90, to: 90, lengths: [0.1, 0.1], width: 0.125, cuts: [0, 1] },
      },
    }),
    ...tail({
      root: [0, 0.112, 0.108],
      tilt: 0.02,
      count: 9,
      spread: 52,
      lengths: [0.1, 0.094],
      width: 0.03,
      stack: 0.0015,
      arch: 4,
      cuts: [0, 0.6, 1],
      round: 0.75,
      paint: () => [dark, back, 0],
      far: { count: 3, width: 0.065, cuts: [0, 1], round: 0.6, spread: 36 },
    }),
  ],
};
