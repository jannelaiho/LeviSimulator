import { cone, ell, mix, noise, ss } from "../character/sdf.mjs";
import { balls, body, SLOT } from "./kit.mjs";

// One of the fell's crown-snow spruces that got up: what it wears is snow and rime in hanging tiers, dark fur
// showing only underneath. The spare bones carry the tree: the tail is its crown and tip, the ears its skirt.
const { back: snow, flank: rime, pale: fur, face: skin, leg: under, dark, horn: nail, nose: glint } = SLOT;

let seed = 11;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const wob = (k) => (rnd() - 0.5) * 2 * k;

const locks = [];
/** A lock of iced fur: thick where it grows, hanging to a point. */
const lock = (bone, [x, y, z], [ox, oz], len, r, k = 0.045) => {
  const tip = [x + ox + wob(0.03), y - len, z + oz + wob(0.03)];
  const mid = [mix(x, tip[0], 0.42) + ox * 0.25, mix(y, tip[1], 0.42), mix(z, tip[2], 0.42) + oz * 0.25];
  const root = cone([x, y, z], mid, r * 0.95, r),
    end = cone(mid, tip, r * 0.9, r * 0.12);
  locks.push({ f: (...q) => Math.min(root(...q), end(...q)), y, len });
  return [
    [bone, root, k],
    [bone, end, 0.03],
  ];
};

/** A tier of them around the body, as a loaded spruce carries its branches. Angle 0 is the front. */
function tier(bone, { y, rx, rz, cz, n, len, r, out = 0.09, from = 0, to = Math.PI * 2, turn = 0 }) {
  const all = [];
  for (let i = 0; i < n; i++) {
    const a = from + ((to - from) * (i + 0.5 + wob(0.22))) / n + turn;
    const s = Math.sin(a),
      c = -Math.cos(a);
    const big = 1 + wob(0.32);
    const b = typeof bone === "function" ? bone(s) : bone;
    all.push(...lock(b, [s * rx, y + wob(0.05), cz + c * rz], [s * out, c * out], len * big, r * (1 + wob(0.38))));
  }
  return all;
}

const skirt = (s) => (Math.abs(s) < 0.35 ? "hips" : s > 0 ? "earR" : "earL");

const torso = [
  ["hips", ell([0, 0.96, 0.07], [0.35, 0.36, 0.31]), 0.1],
  ["chest", ell([0, 1.4, 0.07], [0.4, 0.44, 0.34], -0.08), 0.12],
  ["chest", ell([0, 1.76, 0.1], [0.4, 0.32, 0.32], -0.15), 0.12],
  ["neck", ell([0, 1.98, 0.1], [0.3, 0.24, 0.27], -0.2), 0.08],
  ["chest", ell([0.36, 1.93, 0.05], [0.18, 0.09, 0.2], 0, -0.75), 0.05],
  ["chest", ell([-0.36, 1.95, 0.07], [0.2, 0.11, 0.23], 0, 0.7), 0.05],
  ["chest", ell([0.1, 1.98, 0.37], [0.24, 0.14, 0.13], 0.5), 0.05],
  ["chest", ell([-0.18, 1.72, 0.41], [0.19, 0.12, 0.09], 0.35), 0.04],
  ["chest", ell([0.17, 1.42, 0.41], [0.17, 0.12, 0.08], 0.2), 0.04],
  ...tier("chest", { y: 1.93, rx: 0.36, rz: 0.31, cz: 0.07, n: 9, len: 0.44, r: 0.085, out: 0.1, from: 0.72, to: Math.PI * 2 - 0.72 }),
  ...tier("chest", { y: 1.62, rx: 0.37, rz: 0.33, cz: 0.07, n: 10, len: 0.42, r: 0.085, from: 0.42, to: Math.PI * 2 - 0.42 }),
  ...tier("chest", { y: 1.33, rx: 0.38, rz: 0.34, cz: 0.07, n: 12, len: 0.46, r: 0.082, out: 0.1 }),
  ...tier(skirt, { y: 1.03, rx: 0.36, rz: 0.32, cz: 0.07, n: 13, len: 0.58, r: 0.085, out: 0.14, turn: 0.15 }),
];

/** Snow lies on a loaded spruce in separate cushions, each sagging over the branch below. */
const loads = [
  [0.9, 2.12, 0.29, 0.17, 0.13],
  [1.9, 2.2, 0.27, 0.19, 0.14],
  [2.9, 2.13, 0.25, 0.2, 0.15],
  [4.1, 2.19, 0.29, 0.17, 0.13],
  [5.2, 2.1, 0.28, 0.17, 0.12],
  [0.35, 2.3, 0.17, 0.17, 0.12],
  [1.7, 2.41, 0.18, 0.15, 0.13],
  [3.2, 2.34, 0.17, 0.17, 0.14],
  [4.6, 2.4, 0.2, 0.15, 0.11],
  [5.7, 2.47, 0.12, 0.13, 0.1],
  [0.9, 2.56, 0.12, 0.12, 0.1],
  [2.6, 2.54, 0.11, 0.13, 0.11],
  [4.2, 2.61, 0.11, 0.11, 0.09],
].map(([a, y, out, r, thick]) => {
  const s = Math.sin(a),
    c = -Math.cos(a);
  const bone = y < 2.27 ? "nape" : y < 2.45 ? "tail" : "tailTip";
  return [bone, ell([s * out + 0.01, y, 0.06 + c * out], [r, thick, r], -c * 0.45, -s * 0.45), 0.03];
});

const crown = [
  ["neck", ell([0, 2.02, 0.09], [0.25, 0.2, 0.24]), 0.05],
  ["nape", ell([0.02, 2.08, 0.08], [0.31, 0.16, 0.26]), 0.05],
  ["nape", ell([0.02, 2.1, -0.23], [0.2, 0.085, 0.16], 0.28, -0.12), 0.06],
  ["tail", cone([0, 2.15, 0.07], [0.02, 2.62, 0.07], 0.24, 0.1), 0.03],
  ...loads,
  ["tailTip", ell([0.0, 2.69, 0.04], [0.12, 0.12, 0.115], 0.2, -0.3), 0.04],
  ["tailTip", ell([0.075, 2.79, 0.0], [0.08, 0.065, 0.075], 0.4, -0.6), 0.05],
  ...tier("tail", { y: 2.3, rx: 0.21, rz: 0.2, cz: 0.07, n: 7, len: 0.24, r: 0.045, out: 0.07 }),
  ...tier("nape", { y: 2.1, rx: 0.29, rz: 0.26, cz: 0.06, n: 9, len: 0.36, r: 0.06, out: 0.1, from: 0.7, to: Math.PI * 2 - 0.7 }),
  ...[-0.17, -0.1, -0.045, 0.04, 0.09, 0.165].flatMap((x, i) =>
    lock("nape", [x, 2.07, -0.36 + Math.abs(x) * 0.5], [x * 0.1, -0.02], [0.24, 0.12, 0.17, 0.1, 0.14, 0.2][i], 0.024, 0.02),
  ),
];

const beard = [
  ["jaw", ell([0, 1.67, -0.29], [0.11, 0.06, 0.09]), 0.04],
  ...[-0.115, -0.06, -0.005, 0.05, 0.11].flatMap((x, i) =>
    lock("jaw", [x, 1.68, -0.37 + Math.abs(x) * 0.6], [x * 0.3, -0.07], [0.3, 0.42, 0.34, 0.5, 0.31][i], [0.034, 0.036, 0.03, 0.036, 0.034][i], 0.02),
  ),
  ...[-1, 1].flatMap((s) =>
    [0, 1, 2].flatMap((i) =>
      lock("head", [s * (0.15 - i * 0.012), 1.93 - i * 0.09, -0.21 - i * 0.035], [s * 0.04, -0.03], 0.27 + 0.03 * ((i + s) % 2), 0.032, 0.02),
    ),
  ),
];

const face = [
  ["head", ell([0, 1.87, -0.18], [0.155, 0.2, 0.15]), 0.04],
  ["head", ell([0.07, 1.965, -0.31], [0.085, 0.032, 0.05], 0, -0.26), 0.04],
  ["head", ell([-0.07, 1.97, -0.31], [0.085, 0.032, 0.05], 0, 0.2), 0.04],
  ["head", ell([0.105, 1.835, -0.265], [0.05, 0.035, 0.05], 0, -0.3), 0.03],
  ["head", ell([-0.105, 1.835, -0.265], [0.05, 0.035, 0.05], 0, 0.3), 0.03],
  ["head", cone([0, 1.95, -0.3], [0, 1.82, -0.355], 0.036, 0.055), 0.035],
  ["head", ell([0, 1.8, -0.375], [0.066, 0.04, 0.04]), 0.02],
  ["head", ell([0, 1.735, -0.325], [0.105, 0.06, 0.08], -0.1), 0.035],
];

const arms = ["R", "L"].flatMap((side) => {
  const s = side === "R" ? 1 : -1;
  const [fore, shin, toe] = ["fore", "shin", "toe"].map((b) => b + side);
  const at = (x, y, z) => [x * s, y, z];
  const all = [
    [fore, ell(at(0.4, 1.82, 0.03), [0.155, 0.16, 0.16]), 0.06],
    [fore, cone(at(0.45, 1.8, 0.03), at(0.56, 1.24, 0.05), 0.135, 0.105), 0.06],
    [shin, cone(at(0.56, 1.22, 0.05), at(0.58, 0.66, -0.09), 0.105, 0.075), 0.05],
    [toe, ell(at(0.585, 0.57, -0.11), [0.055, 0.1, 0.065], 0.1), 0.04],
  ];
  const sleeve = (bone, y, x, z, r, n, len, thick, out) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5 + wob(0.25)) / n) * Math.PI * 2;
      const c = Math.cos(a),
        d = Math.sin(a);
      const inside = c < -0.4 ? 0.4 : 1;
      all.push(...lock(bone, at(x + c * r, y + wob(0.05), z + d * r), [c * out * inside * s, d * out], len * (1 + wob(0.25)), thick, 0.04));
    }
  };
  for (const [i, z] of [-0.09, 0.05, 0.18].entries())
    all.push(...lock(fore, at(0.4 - i * 0.02, 1.87 - i * 0.02, z), [s * 0.11, (z - 0.04) * 0.4], 0.38, 0.075));
  sleeve(fore, 1.76, 0.45, 0.03, 0.08, 6, 0.4, 0.075, 0.07);
  sleeve(fore, 1.45, 0.52, 0.04, 0.07, 6, 0.4, 0.07, 0.07);
  sleeve(shin, 1.18, 0.57, 0.05, 0.06, 6, 0.42, 0.065, 0.07);
  sleeve(shin, 0.9, 0.575, -0.02, 0.05, 6, 0.34, 0.052, 0.06);
  return all;
});

const hands = [
  ["toe", ell([0.585, 0.49, -0.12], [0.056, 0.14, 0.105], 0.1), 0.04],
  ["toe", cone([0.57, 0.55, -0.2], [0.535, 0.41, -0.26], 0.04, 0.034), 0.02],
  ["toe", cone([0.535, 0.41, -0.26], [0.515, 0.33, -0.255], 0.034, 0.02), 0.012],
  ...[0, 1, 2, 3].flatMap((i) => {
    const z = -0.205 + i * 0.058;
    const l = [0.15, 0.185, 0.175, 0.13][i];
    return [
      ["toe", cone([0.592, 0.41, z], [0.604, 0.41 - l * 0.6, z - 0.012], 0.035, 0.033), 0.012],
      ["toe", cone([0.604, 0.41 - l * 0.6, z - 0.012], [0.566, 0.41 - l * 1.25, z - 0.008], 0.033, 0.018), 0.01],
    ];
  }),
];

const legs = [
  ["thigh", cone([0.19, 0.9, 0.07], [0.215, 0.5, -0.02], 0.19, 0.13), 0.06],
  ["hock", cone([0.215, 0.5, -0.02], [0.215, 0.16, 0.07], 0.125, 0.1), 0.05],
  ["heel", ell([0.22, 0.075, -0.04], [0.105, 0.07, 0.2], 0.06), 0.04],
  ...[0, 1, 2, 3].map((i) => ["heel", ell([0.15 + i * 0.05, 0.045, -0.235 + i * i * 0.007], [0.028, 0.034, 0.05]), 0.012]),
  ...[0, 1, 2, 3, 4, 5].flatMap((i) => {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    return lock("hock", [0.215 + Math.cos(a) * 0.075, 0.44, 0.0 + Math.sin(a) * 0.075], [Math.cos(a) * 0.05, Math.sin(a) * 0.05], 0.34, 0.06, 0.04);
  }),
];

/** How far down the lock at this point, 0 at its root to 1 at its end. */
function along(q) {
  let near = 0.05,
    t = 0.25;
  for (const l of locks) {
    const d = l.f(...q);
    if (d < near) {
      near = d;
      t = (l.y - q[1]) / l.len;
    }
  }
  return t;
}
const rough = ([x, y, z]) => noise(x * 9, y * 6, z * 9) * 0.2 + noise(x * 26, y * 9, z * 26) * 0.16;
function frost(load) {
  if (load > 0.16) return [rime, snow, ss(0.16, 0.5, load)];
  if (load > -0.3) return [fur, rime, ss(-0.3, 0.16, load)];
  return [fur, under, ss(-0.3, -0.7, load)];
}
/** Every lock carries its snow at the root and shows its own dark fur at the end; the wind is from the left. */
const pelt = (q, [nx, ny]) => frost(ny * 0.75 + (0.38 - along(q)) * 1.4 - nx * 0.18 + rough(q) + ss(1.6, 2.6, q[1]) * 0.18);
/** Each lump of the crown is white on top and dark beneath, where the branches would be. */
const boughs = (q, n) => (along(q) > 0.3 ? pelt(q, n) : frost(n[1] * 1.1 + 0.36 + rough(q) * 0.8 - n[0] * 0.15));
/** Its breath freezes on the ends of the beard. */
const breath = (q) => frost(-0.75 + along(q) * 0.95 + rough(q));

const bare = (q, n) => {
  if (q[1] < 0.225) return [skin, nail, ss(0.225, 0.2, q[1])];
  const back = ss(0.44, 0.56, q[1] + rough(q) * 0.3);
  return back > 0.02 ? [skin, rime, back * 0.8] : [skin, dark, ss(0.2, -0.8, n[0] * Math.sign(q[0])) * 0.55];
};
const paws = (q, n) => {
  if (q[1] < 0.1 && q[2] < -0.17) return [skin, dark, ss(0.06, 0.02, q[1])];
  return frost(n[1] * 0.7 - 0.5 + ss(0.42, 0.12, q[1]) * 0.75 + rough(q));
};
const weathered = ([x, y, z], [, ny]) => {
  const eye = Math.hypot(Math.abs(x) - 0.072, (y - 1.9) * 1.5);
  const hole = Math.hypot(Math.abs(x) - 0.03, y - 1.782) + (z > -0.38 ? 1 : 0);
  const pit = Math.max(ss(0.048, 0.024, eye), ss(0.026, 0.014, hole), ss(0.014, 0.006, Math.abs(y - 1.715 + x * x * 3)) * (z < -0.33 ? 0.9 : 0));
  if (pit > 0.02) return [skin, dark, pit];
  const crease = ss(0.16, 0.0, Math.abs(noise(x * 16, y * 34, z * 16)));
  if (ny > 0.5 && y > 1.93) return [skin, rime, ss(0.5, 0.95, ny) * 0.6];
  return [skin, under, crease * 0.7];
};

/** `keep` is how much of it the far body has: most for the outline and the face, which show at a distance. */
const part = (keep, piece) => ({ ...body({ ...piece, err: 0.05 }), keep });

export default {
  reach: 3,
  shade: 0.26,
  joints: {
    hips: [0, 0.95, 0.07],
    chest: [0, 1.2, 0.07],
    neck: [0, 1.88, 0.05],
    nape: [0, 2.05, 0.04],
    head: [0, 1.95, -0.08],
    jaw: [0, 1.77, -0.17],
    ear: [0.3, 1.1, 0.07],
    tail: [0, 2.27, 0.06],
    tailTip: [0.02, 2.49, 0.09],
    fore: [0.4, 1.86, 0.03],
    shin: [0.56, 1.23, 0.05],
    toe: [0.58, 0.62, -0.09],
    thigh: [0.21, 0.9, 0.07],
    hock: [0.21, 0.5, -0.02],
    heel: [0.21, 0.14, 0.06],
  },
  preview: [
    [0.95, 0.96, 0.97],
    [0.72, 0.77, 0.82],
    [0.36, 0.34, 0.32],
    [0.2, 0.17, 0.16],
    [0.2, 0.19, 0.18],
    [0.06, 0.05, 0.05],
    [0.3, 0.27, 0.23],
    [0.7, 0.75, 0.8],
  ],
  levels: [
    { keep: 1, err: 1 },
    { keep: 0.25, err: 6 },
  ],
  pieces: [
    part(0.26, { solids: torso, lo: [-0.75, 0.42, -0.6], hi: [0.75, 2.4, 0.72], cell: 0.022, paint: pelt, tris: 1240 }),
    part(0.42, { solids: crown, lo: [-0.6, 1.6, -0.6], hi: [0.62, 2.95, 0.62], cell: 0.016, paint: boughs, tris: 560 }),
    part(0.15, { solids: beard, lo: [-0.3, 1.08, -0.5], hi: [0.3, 2.06, -0.06], cell: 0.014, paint: breath, tris: 440 }),
    part(0.35, { solids: face, lo: [-0.2, 1.62, -0.5], hi: [0.2, 2.12, 0.0], cell: 0.01, paint: weathered, tris: 420 }),
    part(0.2, { solids: arms, lo: [-0.86, 0.3, -0.34], hi: [0.86, 2.1, 0.34], cell: 0.016, paint: pelt, tris: 890 }),
    part(0.13, { solids: hands, lo: [-0.7, 0.12, -0.34], hi: [0.7, 0.7, 0.1], cell: 0.012, paint: bare, tris: 460 }),
    part(0.17, { solids: legs, lo: [-0.42, -0.02, -0.32], hi: [0.42, 1.14, 0.32], cell: 0.016, paint: paws, tris: 380 }),
    balls({
      at: [
        [0.07, 1.896, -0.304],
        [-0.07, 1.896, -0.304],
      ],
      radius: [0.027, 0.023, 0.02],
      bone: "head",
      slot: dark,
      nu: 7,
      nv: 3,
    }),
    balls({
      at: [
        [0.064, 1.905, -0.323],
        [-0.076, 1.905, -0.323],
      ],
      radius: 0.007,
      bone: "head",
      slot: glint,
      nu: 4,
      nv: 2,
      far: false,
    }),
  ],
};
