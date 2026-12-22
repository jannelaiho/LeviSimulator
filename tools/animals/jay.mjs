import { cone, ell, noise, ss } from "../character/sdf.mjs";
import { arm, eyes, feet, tail, wings } from "./bird/parts.mjs";
import { body, SLOT, sweep } from "./kit.mjs";

const { back, flank, pale, face, dark, horn, nose: rust } = SLOT;

const solids = [
  ["chest", ell([0, 0.103, -0.03], [0.045, 0.045, 0.053], 0.55), 0.02],
  ["hips", ell([0, 0.092, 0.012], [0.043, 0.04, 0.057], 0.35), 0.035],
  ["hips", ell([0, 0.083, 0.056], [0.022, 0.018, 0.034], 0.22), 0.025],
  ["neck", ell([0, 0.132, -0.052], [0.035, 0.036, 0.035], 0.4), 0.03],
  ["nape", ell([0, 0.15, -0.062], [0.032, 0.03, 0.031]), 0.02],
  ["head", ell([0, 0.166, -0.071], [0.0295, 0.0275, 0.0325], 0.05), 0.02],
  ["head", ell([0, 0.1625, -0.0985], [0.0125, 0.011, 0.012]), 0.016],
  ["thigh", ell([0.021, 0.068, 0.004], [0.014, 0.024, 0.02], -0.2), 0.018],
  ["thigh", cone([0.022, 0.058, 0.006], [0.0225, 0.041, 0.013], 0.0095, 0.005), 0.01],
];

function paint([x, y, z], [, ny]) {
  const r = noise(x * 90, y * 90, z * 50) * 0.004;
  if (z < -0.045 && y > 0.13) {
    // pale tufts over the bill, then a sooty cap down to the eye
    const tuft = ss(-0.089, -0.096, z + r);
    if (tuft > 0.05) return [face, pale, tuft * 0.85];
    const cap = ss(0.1595, 0.1655, y + r + (z + 0.07) * 0.25);
    return [back, face, cap];
  }
  const rump = ss(0.034, 0.05, z + r) * ss(-0.3, 0.1, ny + 0.2);
  if (rump > 0.03) return [back, rust, rump];
  const vent = ss(0.0, 0.05, z + r) * ss(-0.1, -0.6, ny);
  if (vent > 0.03) return [flank, rust, vent * 0.6];
  return [flank, back, ss(-0.35, 0.35, ny + r * 20)];
}

const ARM = {
  shoulder: [0.027, 0.123, -0.034],
  tilt: 0.36,
  wrist: [0.11, -0.016],
};

export default {
  reach: 0.5,
  shade: 0.018,
  joints: {
    ...arm(ARM),
    hips: [0, 0.09, 0.012],
    chest: [0, 0.098, -0.008],
    neck: [0, 0.118, -0.042],
    nape: [0, 0.14, -0.056],
    head: [0, 0.154, -0.064],
    jaw: [0, 0.158, -0.096],
    tail: [0, 0.084, 0.062],
    tailTip: [0, 0.066, 0.135],
    thigh: [0.021, 0.076, 0.002],
    hock: [0.0225, 0.042, 0.013],
    heel: [0.0225, 0.007, 0.0],
  },
  preview: [
    [0.42, 0.39, 0.36],
    [0.56, 0.52, 0.48],
    [0.7, 0.66, 0.58],
    [0.2, 0.17, 0.15],
    [0.1, 0.1, 0.1],
    [0.05, 0.05, 0.05],
    [0.1, 0.1, 0.1],
    [0.66, 0.34, 0.14],
  ],
  levels: [
    { keep: 1, err: 1 },
    { keep: 0.25, err: 8 },
  ],
  pieces: [
    body({ solids, lo: [-0.055, 0.032, -0.118], hi: [0.055, 0.205, 0.1], cell: 0.003, paint, tris: 440, err: 0.012 }),
    sweep({
      paths: [
        [
          [0, 0.1625, -0.102, 0.0062],
          [0, 0.1625, -0.115, 0.0046],
          [0, 0.1595, -0.128, 0.0009],
        ],
      ],
      sides: 5,
      bone: "head",
      flat: 0.75,
      paint: () => [horn, dark, 0.2],
    }),
    eyes([0.0258, 0.1675, -0.084], 0.0046),
    ...feet({
      at: [0.0225, 0.005, 0],
      toes: 0.019,
      back: 0.015,
      r: 0.0021,
      sides: 3,
      shank: [
        [0.0225, 0.046, 0.0125, 0.0036],
        [0.0225, 0.006, 0, 0.0026],
      ],
    }),
    ...wings({
      ...ARM,
      span: 0.245,
      chord: 0.1,
      nose: 0.006,
      camber: 0.02,
      hand: 0.046,
      stack: 0.0016,
      sleeve: [
        [0, 0.062, 0.0085],
        [0.5, 0.064, 0.0075],
        [1, 0.058, 0.006],
        [2, 0.036, 0.0025],
      ],
      primaries: {
        count: 8,
        from: 24,
        to: 84,
        hand: 0.046,
        lengths: [0.094, 0.102, 0.116, 0.118, 0.086],
        width: [0.03, 0.02],
        round: 0.5,
        cuts: [0, 0.6, 0.88, 1],
      },
      secondaries: { count: 5, from: 95, to: 87, lengths: [0.09, 0.096], width: 0.042, cuts: [0, 1] },
      paint: {
        primary: (c, g, q) => [face, back, q < 0 ? 0.35 : 0.1 + 0.25 * (1 - g) * c],
        secondary: (c, t, q) => [face, back, q < 0 ? 0.75 : 0.45 + 0.3 * (1 - t) * c],
        under: () => [back, rust, 0.25],
        // rust patch over the roots of the hand feathers
        sleeve: (t, j) =>
          j === 4 ? [rust, back, 0.35] : t >= 1 && (j === 2 || j === 3) ? [rust, back, 0.3] : t >= 1 ? [back, rust, 0.12] : [back, flank, j ? 0.1 : 0.3],
      },
      far: {
        sleeve: [
          [0, 0.062, 0.0085],
          [1, 0.058, 0.006],
          [2, 0.036, 0.002],
        ],
        primaries: { count: 4, from: 24, to: 80, lengths: [0.096, 0.112, 0.116, 0.092], width: [0.048, 0.03], round: 0.3, cuts: [0, 0.8, 1] },
        secondaries: { count: 1, start: 0.5, from: 90, to: 90, lengths: [0.094, 0.094], width: 0.115, cuts: [0, 1] },
      },
    }),
    ...tail({
      root: [0, 0.0855, 0.055],
      tilt: 0.24,
      count: 7,
      spread: 40,
      lengths: [0.162, 0.118],
      shape: 1.4,
      width: 0.032,
      stack: 0.0014,
      arch: 2.5,
      cuts: [0, 0.6, 0.9, 1],
      round: 0.6,
      paint: (c, g) => (Math.abs(g) < 0.1 ? [back, rust, 0.35 * (1 - c)] : [rust, back, 0.12]),
      under: () => [rust, back, 0.05],
      far: { count: 3, width: 0.062, cuts: [0, 1], round: 0.5, spread: 28 },
    }),
  ],
};
