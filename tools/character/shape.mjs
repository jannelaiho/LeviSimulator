// The character's shape, sculpted from smooth-blended distance fields. Forward is -z, y is up; arms and legs stand a
// little apart in the bind pose. The sizes in SKELETON must match game/src/npc/skeleton.ts (tests/body-unit.mjs).
import { add, clamp, cone, ell, loft, mix, mul, noise, rbox, smax, smin, ss, sub } from "./sdf.mjs";

export const SKELETON = { hipY: 0.92, hipX: 0.1, thigh: 0.42, shin: 0.42, torso: 0.05, shX: 0.165, shY: 0.43, ua: 0.29, fa: 0.27, neck: 0.56, head: 1.55 };
export const BONES = [
  ...["pelvis", "torso", "head", "uaL", "faL", "uaR", "faR", "thL", "shL", "ftL", "thR", "shR", "ftR"],
  ...["hsL", "hsR", "heL", "heR", "hhL", "hhR", "hkL", "hkR", "neck", "spine", "hdL", "hdR"],
];
const MAT = {
  jacket: 0,
  pants: 1,
  glove: 2,
  boot: 3,
  skin: 4,
  hair: 5,
  beanie: 6,
  helmet: 7,
  lens: 8,
  dark: 9,
  fur: 10,
  eye: 11,
  scarf: 12,
  pack: 13,
  pom: 14,
  top: 15,
  legs: 16,
};
// 1 to 31 are FEAT bit numbers in game/src/npc/rig.ts; from 40 they are the switches read in body/shader.ts
const SHOW = { beard: 1, mustache: 2, braids: 3, ponytail: 4, hair: 5, furTrim: 12, pack: 13, mitten: 15, glove: 22 };
const WEAR = {
  beanie: 40,
  helmet: 41,
  furHat: 42,
  scarf: 43,
  jacket: 44,
  slimTop: 45,
  trousers: 46,
  bareLegs: 47,
  goggles: 48,
  cap: 49,
  headband: 50,
  hood: 51,
  glasses: 52,
};

const S = SKELETON;
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
const ARM = 0.55;
const LEG = 0.09;
const T0 = S.hipY + S.torso;
const t = (y) => T0 + y;
const armDir = [Math.sin(ARM), -Math.cos(ARM), 0];
const legDir = [Math.sin(LEG), -Math.cos(LEG), 0];
const shoulder = [S.shX, t(S.shY), 0];
const elbow = add(shoulder, mul(armDir, S.ua));
const wrist = add(elbow, mul(armDir, S.fa));
const hip = [S.hipX, S.hipY, 0];
const knee = add(hip, mul(legDir, S.thigh));
const ankle = add(knee, mul(legDir, S.shin));
const neckY = t(S.neck);

const pieces = [];
function piece(f, lo, hi, cell, tris, mat, show, weights, extra = {}) {
  pieces.push({ f, lo, hi, cell, tris, mat, show, weights, ...extra });
}

// ---- bone weights ------------------------------------------------------------------------------------------------

const put = (w, bone, v) => {
  if (v > 1e-4) w[bone] = (w[bone] ?? 0) + v;
};
const along = (p, o, d) => (Math.abs(p[0]) - o[0]) * d[0] + (p[1] - o[1]) * d[1] + (p[2] - o[2]) * d[2];
function armWeights(w, p, k) {
  const s = along(p, shoulder, armDir);
  const [clavicle, upper, joint, fore, hand] = p[0] < 0 ? [B.hsL, B.uaL, B.heL, B.faL, B.hdL] : [B.hsR, B.uaR, B.heR, B.faR, B.hdR];
  const a = ss(-0.05, 0.03, s);
  const b = ss(0.03, 0.1, s);
  const c = ss(S.ua - 0.06, S.ua, s);
  const d = ss(S.ua, S.ua + 0.06, s);
  const e = ss(S.ua + S.fa - 0.03, S.ua + S.fa + 0.02, s);
  put(w, B.torso, k * (1 - a));
  put(w, clavicle, k * (a - b));
  put(w, upper, k * (b - c));
  put(w, joint, k * (c - d));
  put(w, fore, k * (d - e));
  put(w, hand, k * e);
}
const legWeights = (p) => {
  const w = {};
  const s = along(p, hip, legDir);
  const right = ss(-0.03, 0.03, p[0]);
  const a = ss(-0.08, 0, s);
  const b = ss(0, 0.1, s);
  const c = ss(S.thigh - 0.065, S.thigh, s);
  const d = ss(S.thigh, S.thigh + 0.065, s);
  const e = ss(S.thigh + S.shin - 0.05, S.thigh + S.shin + 0.03, s);
  for (const [q, joint, thigh, kneeJoint, shin, foot] of [
    [1 - right, B.hhL, B.thL, B.hkL, B.shL, B.ftL],
    [right, B.hhR, B.thR, B.hkR, B.shR, B.ftR],
  ]) {
    put(w, B.pelvis, q * (1 - a));
    put(w, joint, q * (a - b));
    put(w, thigh, q * (b - c));
    put(w, kneeJoint, q * (c - d));
    put(w, shin, q * (d - e));
    put(w, foot, q * e);
  }
  return w;
};
function trunkWeights(w, p, k) {
  const y = p[1];
  const a = ss(S.hipY - 0.02, S.hipY + 0.1, y);
  const b = ss(S.hipY + 0.08, S.hipY + 0.22, y);
  const hem = ss(S.hipY + 0.05, S.hipY - 0.09, y) * 0.92;
  const right = ss(-0.045, 0.045, p[0]);
  const deep = ss(S.hipY - 0.02, S.hipY - 0.14, y) * 0.6;
  put(w, B.torso, k * b);
  put(w, B.spine, k * (a - b));
  put(w, B.pelvis, k * (1 - a) * (1 - hem));
  for (const [q, joint, thigh] of [
    [1 - right, B.hhL, B.thL],
    [right, B.hhR, B.thR],
  ]) {
    put(w, joint, k * (1 - a) * hem * q * (1 - deep));
    put(w, thigh, k * (1 - a) * hem * q * deep);
  }
}
const nearArm = cone(shoulder, wrist, 0.06, 0.05);
const nearTorso = loft([
  [S.hipY - 0.2, 0.15, 0.1, 2.3, 0],
  [t(S.shY) - 0.06, 0.155, 0.11, 2.3, 0],
  [neckY + 0.1, 0.08, 0.08, 2, 0],
]);
const upperWeights = (p) => {
  const w = {};
  const a = ss(-0.03, 0.035, nearTorso(...p) - nearArm(Math.abs(p[0]), p[1], p[2]));
  armWeights(w, p, a);
  trunkWeights(w, p, 1 - a);
  return w;
};
const headWeights = (p) => {
  const y = (p[1] - neckY) / S.head;
  const onHead = ss(-0.03, 0.03, y);
  const offTorso = ss(-0.07, -0.02, y);
  const w = {};
  put(w, B.torso, 1 - offTorso);
  put(w, B.neck, offTorso - onHead);
  put(w, B.head, onHead);
  return w;
};
const bootWeights = (p) => {
  const w = {};
  const k = ss(ankle[1] + 0.005, ankle[1] + 0.06, p[1]);
  put(w, p[0] < 0 ? B.ftL : B.ftR, 1 - k);
  put(w, p[0] < 0 ? B.shL : B.shR, k);
  return w;
};
const handWeights = (p) => ({ [p[0] < 0 ? B.hdL : B.hdR]: 1 });
const torsoWeights = () => ({ [B.torso]: 1 });
const onHead = () => ({ [B.head]: 1 });
const neckBlend = (k) => () => ({ [B.torso]: 1 - k, [B.neck]: k });

// ---- jacket ------------------------------------------------------------------------------------------------------

const bump = (s, r, amp) => amp * Math.exp(-((s / r) ** 2));
const trunk = loft(
  [
    [t(-0.23), 0.205, 0.165, 2.1, 0.01],
    [t(-0.14), 0.2, 0.165, 2.1, 0.008],
    [t(-0.03), 0.18, 0.15, 2.1, 0],
    [t(0.09), 0.166, 0.138, 2.1, -0.004],
    [t(0.2), 0.16, 0.13, 2.1, -0.004],
    [t(0.32), 0.156, 0.12, 2.1, 0],
    [t(0.415), 0.134, 0.104, 2.1, 0.006],
    [t(0.485), 0.1, 0.092, 2, 0.01],
    [t(0.56), 0.09, 0.09, 2, 0.008],
  ],
  0,
  0,
  0.018,
);
const upperSleeve = cone(shoulder, elbow, 0.068, 0.062);
const lowerSleeve = cone(elbow, add(wrist, mul(armDir, -0.012)), 0.062, 0.066);
const slope = cone([0.05, t(S.neck - 0.07), 0.012], add(shoulder, [-0.012, -0.002, 0]), 0.055, 0.0544);
const cuff = cone(add(wrist, mul(armDir, -0.035)), add(wrist, mul(armDir, -0.008)), 0.072, 0.071);
const collar = loft(
  [
    [t(0.45), 0.11, 0.105, 2, 0.01],
    [t(0.53), 0.112, 0.11, 2, 0.004],
    [t(0.61), 0.118, 0.116, 2, -0.004],
  ],
  0,
  0,
  0.02,
);
const collarHole = loft(
  [
    [t(0.54), 0.085, 0.085, 2, 0],
    [t(0.76), 0.107, 0.105, 2, -0.004],
  ],
  0,
  0,
  0.01,
);
const hoodTop = ell([0, t(0.47), 0.118], [0.14, 0.085, 0.065], -0.5);
const hoodTail = ell([0, t(0.39), 0.14], [0.085, 0.1, 0.045], -0.2);
const hemHole = ell([0, t(-0.255), 0.005], [0.193, 0.075, 0.153]);
function folds(x, y, z) {
  const ax = Math.abs(x);
  const s = (ax - shoulder[0]) * armDir[0] + (y - shoulder[1]) * armDir[1];
  const onArm = clamp(ss(0.02, -0.02, upperSleeve(ax, y, z) - trunk(x, y, z)) + ss(0.02, -0.02, lowerSleeve(ax, y, z)));
  const soft = noise(x * 13 + 3, y * 13, z * 13) * 0.5 + noise(x * 27, y * 27 + 5, z * 27) * 0.25;
  const sleeve =
    Math.sin(s * 150 + noise(x * 20, y * 20, z * 20) * 3.2) * bump(s - S.ua, 0.075, 0.0052) +
    Math.sin(s * 175 + z * 24) * bump(s - S.ua - S.fa + 0.05, 0.045, 0.0036);
  const waist = Math.sin(y * 105 + Math.sin(x * 16 + z * 9) * 1.8) * bump(y - t(0.03), 0.09, 0.0045);
  return soft * 0.005 + onArm * sleeve + (1 - onArm) * waist;
}
const jacket = (x, y, z) => {
  const ax = Math.abs(x);
  const sleeve = smin(smin(upperSleeve(ax, y, z), lowerSleeve(ax, y, z), 0.03), cuff(ax, y, z), 0.008);
  let d = smin(smin(trunk(x, y, z), slope(ax, y, z), 0.05), sleeve, 0.055);
  d = smin(d, smin(hoodTop(x, y, z), hoodTail(x, y, z), 0.06), 0.022);
  d = smin(d, collar(x, y, z), 0.02) - folds(x, y, z);
  return smax(smax(d, -hemHole(x, y, z), 0.012), -collarHole(x, y, z), 0.012);
};
const armSpan = wrist[0] + 0.09;
piece(jacket, [-armSpan, t(-0.27), -0.27], [armSpan, t(0.72), 0.3], 0.0088, 2600, MAT.jacket, WEAR.jacket, upperWeights, { err: 0.02, solid: true });

// ---- slim top: bare skin in the sauna, a knitted jumper indoors --------------------------------------------------

const slimTrunk = loft(
  [
    [t(-0.16), 0.15, 0.115, 2.2, 0.008],
    [t(-0.06), 0.152, 0.116, 2.2, 0.006],
    [t(0.06), 0.14, 0.104, 2.2, 0.002],
    [t(0.18), 0.146, 0.106, 2.25, 0],
    [t(0.3), 0.152, 0.106, 2.25, 0.002],
    [t(0.4), 0.13, 0.094, 2.1, 0.008],
    [t(0.475), 0.092, 0.082, 2, 0.01],
    [t(0.54), 0.078, 0.078, 2, 0.01],
  ],
  0,
  0,
  0.016,
);
const slimUpper = cone(shoulder, elbow, 0.057, 0.046);
const slimLower = cone(elbow, add(wrist, mul(armDir, 0.02)), 0.047, 0.032);
const slimEnd = (ax, y) => (ax - wrist[0]) * armDir[0] + (y - wrist[1]) * armDir[1] + 0.004;
const slimSlope = cone([0.045, t(S.neck - 0.075), 0.012], add(shoulder, [-0.012, -0.004, 0]), 0.044, 0.046);
const slimTop = (x, y, z) => {
  const ax = Math.abs(x);
  return smin(smin(slimTrunk(x, y, z), slimSlope(ax, y, z), 0.045), smin(slimUpper(ax, y, z), smax(slimLower(ax, y, z), slimEnd(ax, y), 0.004), 0.03), 0.045);
};
piece(slimTop, [-armSpan, t(-0.2), -0.2], [armSpan, t(0.6), 0.2], 0.0088, 1500, MAT.top, WEAR.slimTop, upperWeights, { err: 0.02, levels: [1500, 680, 180] });

// ---- trousers ----------------------------------------------------------------------------------------------------

const kneeCap = add(knee, [0, 0, -0.006]);
const calf = add(knee, add(mul(legDir, S.shin * 0.35), [0, 0, 0.012]));
const trouserHem = add(ankle, mul(legDir, -0.035));
const thighCloth = cone(add(hip, [0, -0.03, 0]), kneeCap, 0.092, 0.064);
const shinUpper = cone(kneeCap, calf, 0.064, 0.064);
const shinLower = cone(calf, trouserHem, 0.064, 0.082);
const seat = ell([0, S.hipY, 0.012], [0.168, 0.12, 0.13]);
const trousers = (x, y, z) => {
  const ax = Math.abs(x);
  const s = (ax - hip[0]) * legDir[0] + (y - hip[1]) * legDir[1];
  let d = smin(smin(thighCloth(ax, y, z), shinUpper(ax, y, z), 0.03), shinLower(ax, y, z), 0.04);
  d = smin(d, seat(x, y, z), 0.06);
  d -=
    noise(x * 12, y * 12 + 9, z * 12) * 0.003 +
    Math.sin(s * 125 + noise(x * 18, y * 18, z * 18) * 3) *
      (bump(s - S.thigh, 0.06, 0.0055) + bump(s - S.thigh - S.shin + 0.06, 0.05, 0.006) + bump(s - 0.06, 0.05, 0.004));
  if (y > t(-0.225)) d = smax(d, trunk(x, y, z) + 0.016 - 0.03 * (1 - ss(t(-0.225), t(-0.18), y)), 0.01);
  const below = (ax - trouserHem[0]) * legDir[0] + (y - trouserHem[1]) * legDir[1] + z * 0.12 - 0.03;
  return smax(d, below, 0.012);
};
piece(trousers, [-0.3, 0.03, -0.24], [0.3, S.hipY + 0.16, 0.24], 0.0088, 1300, MAT.pants, WEAR.trousers, legWeights, { solid: true });

// ---- bare legs, feet and a towel ---------------------------------------------------------------------------------

const slimThigh = cone(add(hip, [0, -0.02, 0]), kneeCap, 0.084, 0.054);
const slimCalf = cone(kneeCap, calf, 0.054, 0.053);
const slimShin = cone(calf, add(ankle, [0, 0.01, 0.01]), 0.053, 0.036);
const heel = ell([0, 0.034, 0.03], [0.034, 0.034, 0.036]);
const sole = cone([0, 0.028, 0.02], [0.004, 0.022, -0.115], 0.032, 0.026);
const instep = cone([0, 0.075, 0.008], [0.002, 0.03, -0.075], 0.034, 0.026);
const towel = loft(
  [
    [S.hipY - 0.33, 0.2, 0.135, 2.3, -0.004],
    [S.hipY - 0.15, 0.192, 0.136, 2.3, 0.002],
    [S.hipY + 0.02, 0.17, 0.13, 2.2, 0.006],
    [S.hipY + 0.1, 0.158, 0.122, 2.2, 0.006],
  ],
  0,
  0,
  0.012,
);
// Nobody sees the legs higher up inside the towel, and simplified triangles there would show through it.
const LEG_TOP = S.hipY - 0.2;
const bareLegs = (x, y, z) => {
  const ax = Math.abs(x);
  const fx = ax - ankle[0];
  let d = smin(smin(slimThigh(ax, y, z), slimCalf(ax, y, z), 0.03), slimShin(ax, y, z), 0.03);
  d = smax(d + 0.045 * ss(S.hipY - 0.335, S.hipY - 0.26, y), y - LEG_TOP, 0.01);
  const foot = smax(smin(smin(heel(fx, y, z), sole(fx, y, z), 0.02), instep(fx, y, z), 0.03), 0.004 - y, 0.008);
  return smin(d, foot, 0.03);
};
piece(bareLegs, [-0.26, -0.01, -0.19], [0.26, LEG_TOP + 0.03, 0.2], 0.0085, 1500, MAT.legs, WEAR.bareLegs, legWeights, { err: 0.02 });
const towelWeights = (p) => {
  const w = {};
  const right = ss(-0.16, 0.16, p[0]);
  const low = ss(S.hipY + 0.04, S.hipY - 0.2, p[1]);
  put(w, B.pelvis, 1 - low);
  const withThigh = mix(0.65, 0.95, ss(S.hipY - 0.12, S.hipY - 0.28, p[1]));
  put(w, B.hhL, low * (1 - right) * (1 - withThigh));
  put(w, B.thL, low * (1 - right) * withThigh);
  put(w, B.hhR, low * right * (1 - withThigh));
  put(w, B.thR, low * right * withThigh);
  return w;
};
const towelCloth = (x, y, z) => towel(x, y, z) - Math.sin(Math.atan2(x, z) * 16 + y * 6) * 0.0025;
piece(towelCloth, [-0.24, S.hipY - 0.36, -0.18], [0.24, S.hipY + 0.14, 0.19], 0.009, 520, MAT.pants, WEAR.bareLegs, towelWeights, { err: 0.02 });

// ---- boots -------------------------------------------------------------------------------------------------------

const K = 1.2;
const shaft = cone([0, 0.07 * K, 0.008], [0.006, ankle[1] + 0.05, 0.004], 0.049 * K, 0.034 * K);
const bootHeel = ell([0, 0.04 * K, 0.026], [0.046 * K, 0.046 * K, 0.05 * K]);
const toe = ell([0.004, 0.034 * K, -0.07 * K], [0.052 * K, 0.056 * K, 0.092 * K]);
const tongue = cone([0, 0.075 * K, -0.02], [0, 0.05 * K, -0.08 * K], 0.036 * K, 0.03 * K);
const outsole = loft(
  [
    [0, 0.052 * K, 0.135 * K, 2.5, -0.05 * K],
    [0.024 * K, 0.054 * K, 0.138 * K, 2.5, -0.05 * K],
  ],
  0,
  0,
  0.006,
);
const boots = (x, y, z) => {
  const px = Math.abs(x) - ankle[0] - 0.004;
  let d = smin(shaft(px, y, z), bootHeel(px, y, z), 0.03);
  d = smin(smin(d, toe(px, y, z), 0.05), tongue(px, y, z), 0.03);
  return Math.min(smax(d, 0.016 * K - y, 0.01), outsole(px, y, z));
};
piece(boots, [-ankle[0] - 0.12, -0.02, -0.29], [ankle[0] + 0.12, ankle[1] + 0.16, 0.14], 0.0075, 760, MAT.boot, WEAR.trousers, bootWeights, { solid: true });

// ---- hands: u runs along the arm, the thumb is on the forward side -----------------------------------------------

const HAND = 1.3;
const hand =
  (f, size = HAND) =>
  (x, y, z) => {
    const dx = Math.abs(x) - wrist[0];
    const dy = y - wrist[1];
    return f((dx * armDir[0] + dy * armDir[1]) / size, (dx * -armDir[1] + dy * armDir[0]) / size, z / size) * size;
  };
const wristStub = cone([-0.03, 0, 0], [0.012, 0, 0], 0.04, 0.034);
const mittenPalm = ell([0.05, -0.004, 0.002], [0.048, 0.024, 0.043]);
const mittenTip = ell([0.098, -0.014, 0.002], [0.044, 0.023, 0.04], 0, -0.35);
const mittenThumb = cone([0.03, -0.006, -0.034], [0.078, -0.02, -0.056], 0.018, 0.0155);
const mitten = hand((u, v, z) => smin(smin(smin(wristStub(u, v, z), mittenPalm(u, v, z), 0.025), mittenTip(u, v, z), 0.03), mittenThumb(u, v, z), 0.014));
const HAND_SIZE = 1.18;
const wristRound = cone([-0.075, 0, 0], [0.012, 0, 0], 0.014, 0.029);
const handHeel = ell([0.034, -0.002, 0.004], [0.034, 0.0165, 0.03]);
const thumbMound = ell([0.036, -0.0095, -0.022], [0.031, 0.0135, 0.0155], 0, 0, -0.35);
// knuckle along the arm, knuckle across the palm, length, how far it spreads, how far it bends
const FINGERS = [
  [0.083, -0.0305, 0.067, -0.09, 0.2],
  [0.088, -0.0102, 0.075, -0.03, 0.26],
  [0.084, 0.0102, 0.069, 0.06, 0.34],
  [0.075, 0.0292, 0.055, 0.17, 0.42],
].map(([u, z, length, spread, bend], i) => {
  const knuckle = [u, 0.0035 - Math.abs(i - 1.2) * 0.0015, z];
  const step = (from, l, angle) => add(from, mul([Math.cos(angle) * Math.cos(spread), -Math.sin(angle), Math.cos(angle) * Math.sin(spread)], l));
  const second = step(knuckle, length * 0.44, bend);
  const third = step(second, length * 0.31, bend + 0.42);
  const tip = step(third, length * 0.25, bend + 0.72);
  const r = i === 3 ? 0.0079 : 0.0089;
  return {
    palm: cone([0.012, 0, z * 0.6], knuckle, 0.0145, 0.0112),
    joints: [cone(knuckle, second, r * 1.06, r), cone(second, third, r, r * 0.95), cone(third, tip, r * 0.95, r * 0.86)],
  };
});
const THUMB = [
  [0.028, -0.009, -0.026],
  [0.055, -0.017, -0.047],
  [0.079, -0.0245, -0.056],
  [0.1, -0.03, -0.057],
];
const thumb = [cone(THUMB[0], THUMB[1], 0.0145, 0.0112), cone(THUMB[1], THUMB[2], 0.0112, 0.0101), cone(THUMB[2], THUMB[3], 0.0101, 0.0088)];
const chain = (parts, k) => (u, v, z) => parts.reduce((d, part) => smin(d, part(u, v, z), k), 1);
const palm = chain([wristRound, handHeel, ...FINGERS.map((f) => f.palm)], 0.016);
const digits = [...FINGERS.map((f) => chain(f.joints, 0.004)), chain(thumb, 0.005)];
const glove = hand((u, v, z) => {
  const fingers = Math.min(...digits.slice(0, 4).map((d) => d(u, v, z)));
  return smin(smin(smin(palm(u, v, z), thumbMound(u, v, z), 0.012), fingers, 0.007), digits[4](u, v, z), 0.011);
}, HAND_SIZE);
const gloveWeights = (p) => {
  const w = {};
  armWeights(w, p, 1);
  return w;
};
const handHi = [wrist[0] + 0.14 * HAND, wrist[1] + 0.07, 0.09 * HAND];
const handLo = [-handHi[0], wrist[1] - 0.17 * HAND, -handHi[2]];
piece(mitten, handLo, handHi, 0.0062, 560, MAT.glove, SHOW.mitten, handWeights);
piece(glove, handLo, handHi, 0.0034, 1700, MAT.glove, SHOW.glove, gloveWeights, { err: 0.02, levels: [1700, 900, 260] });

// ---- head, in its own units above the neck joint -----------------------------------------------------------------

const H = S.head;
const neckAt = [0, neckY, 0];
const inHead = (f) => (x, y, z) => f(x / H, (y - neckY) / H, z / H) * H;
const mirrored = (f) => (x, y, z) => f(Math.abs(x), y, z);
function headPiece(f, lo, hi, cell, tris, mat, show, extra = {}, weights = onHead) {
  piece(inHead(f), add(neckAt, mul(lo, H)), add(neckAt, mul(hi, H)), cell * H, tris, mat, show, weights, extra);
}
const EYE = [0.0335, 0.108, -0.0705];
const EYE_R = 0.0225;
const SKULL = [
  [ell([0, 0.082, -0.016], [0.0735, 0.056, 0.071]), 0.05],
  [ell([0, 0.04, -0.056], [0.024, 0.016, 0.02]), 0.035],
  [mirrored(ell([0.047, 0.078, -0.052], [0.026, 0.022, 0.024])), 0.025],
];
const cranium = ell([0, 0.137, 0.008], [0.0885, 0.088, 0.0935]);
const socket = ell([0.034, 0.109, -0.092], [0.0245, 0.0235, 0.021]);
const nose = cone([0, 0.103, -0.085], [0, 0.087, -0.1], 0.0075, 0.0125);
const lips = ell([0, 0.0525, -0.079], [0.019, 0.0055, 0.009]);
const ear = ell([0.0905, 0.1, 0.012], [0.012, 0.028, 0.021], 0.2);
const earHollow = ell([0.1, 0.102, 0.004], [0.008, 0.017, 0.012]);
const neckStem = cone([0, -0.07, 0.004], [0, 0.05, 0.008], 0.042, 0.046);
const skull = (x, y, z) => {
  const ax = Math.abs(x);
  let d = cranium(x, y, z);
  for (const [f, k] of SKULL) d = smin(d, f(x, y, z), k);
  d = smax(d, -socket(ax, y, z), 0.012);
  d = smin(smin(d, nose(x, y, z), 0.014), lips(x, y, z), 0.01);
  d = smin(d, smax(ear(ax, y, z), -earHollow(ax, y, z), 0.005), 0.01);
  return smin(d, neckStem(x, y, z), 0.025);
};
headPiece(skull, [-0.115, -0.08, -0.13], [0.115, 0.25, 0.13], 0.0038, 1700, MAT.skin, 0, { err: 0.008, solid: true }, headWeights);
export const eyes = { centre: add(neckAt, mul(EYE, H)), radius: EYE_R * H };
pieces.push({ ball: eyes, tris: 176, mat: MAT.eye, show: 0, weights: onHead });
headPiece(
  mirrored(cone([0.018, 0.1535, -0.0925], [0.052, 0.1495, -0.074], 0.0056, 0.0036)),
  [-0.07, 0.11, -0.12],
  [0.07, 0.165, -0.06],
  0.0022,
  90,
  MAT.hair,
  0,
  {
    err: 0.05,
    small: true,
  },
);

const strands = (x, y, z) => noise(x * 42 + 2, y * 16, z * 42) * 0.0035 + noise(x * 90, y * 30, z * 90) * 0.0016;
const hairShell = ell([0, 0.137, 0.01], [0.0985, 0.1, 0.105]);
const sideburn = cone([0.09, 0.155, -0.026], [0.088, 0.1, -0.02], 0.009, 0.0065);
const hair = (x, y, z) => {
  const line = z < -0.02 ? 0.159 - 0.25 * (Math.abs(x) - 0.03) : mix(0.153, 0.075, ss(-0.02, 0.05, z));
  return smin(smax(hairShell(x, y, z) - strands(x, y, z), line - y, 0.012), sideburn(Math.abs(x), y, z), 0.008);
};
headPiece(hair, [-0.12, 0.05, -0.13], [0.12, 0.265, 0.13], 0.0056, 620, MAT.hair, SHOW.hair);
const ponyKnot = ell([0, 0.12, 0.118], [0.023, 0.026, 0.026]);
const ponyTop = cone([0, 0.112, 0.128], [0, 0.03, 0.146], 0.023, 0.027);
const ponyEnd = cone([0, 0.03, 0.146], [0, -0.05, 0.13], 0.026, 0.006);
const ponytail = (x, y, z) => smin(ponyKnot(x, y, z), smin(ponyTop(x, y, z), ponyEnd(x, y, z), 0.02), 0.012) - strands(x, y, z);
// The end stays lying on the back when the head tips back.
const ponyWeights = (p) => {
  const lies = 0.75 * ss(0.1, -0.03, (p[1] - neckY) / S.head);
  const w = {};
  put(w, B.head, 1 - lies);
  put(w, B.torso, lies);
  return w;
};
headPiece(ponytail, [-0.05, -0.075, 0.07], [0.05, 0.16, 0.19], 0.0058, 220, MAT.hair, SHOW.ponytail, {}, ponyWeights);
const plaits = [0, 1, 2, 3, 4, 5].map((i) =>
  ell([Math.sin(i * 2.2) * 0.003, 0.082 - i * 0.028, 0.012 - i * 0.004], [0.0165 - i * 0.0012, 0.02, 0.0165 - i * 0.0012]),
);
const braids = (x, y, z) => plaits.reduce((d, f) => smin(d, f(Math.abs(x) - 0.096, y, z), 0.005), 1);
headPiece(braids, [-0.125, -0.09, -0.035], [0.125, 0.11, 0.045], 0.0052, 420, MAT.hair, SHOW.braids);
const beardMouth = ell([0, 0.05, -0.1], [0.021, 0.0075, 0.05]);
const beard = (x, y, z) => {
  const d = skull(x, y, z) - mix(0.0115, 0.005, ss(0.045, 0.085, Math.abs(x))) - strands(x, y, z) * 1.2;
  const top = 0.083 + 0.55 * Math.max(0, Math.abs(x) - 0.03);
  return smax(smax(smax(d, y - top, 0.012), 0.012 - y, 0.012), smax(z - 0.02, -beardMouth(x, y, z), 0.005), 0.008);
};
headPiece(beard, [-0.115, -0.01, -0.125], [0.115, 0.14, 0.03], 0.005, 420, MAT.hair, SHOW.beard);
headPiece(
  mirrored(cone([0.004, 0.072, -0.093], [0.027, 0.065, -0.078], 0.0068, 0.0035)),
  [-0.045, 0.042, -0.12],
  [0.045, 0.097, -0.055],
  0.0035,
  120,
  MAT.hair,
  SHOW.mustache,
  {
    small: true,
  },
);

// ---- hats --------------------------------------------------------------------------------------------------------

const BRIM = 0.15;
const HW = 0.102;
const HD = 0.108;
const tilted = (f) => (x, y, z) => f(x, y + z * 0.16, z);
const beanieHem = loft(
  [
    [BRIM - 0.006, HW + 0.007, HD + 0.006, 2, 0.012],
    [BRIM + 0.018, HW + 0.01, HD + 0.009, 2, 0.012],
    [BRIM + 0.044, HW + 0.004, HD + 0.003, 2, 0.012],
  ],
  0,
  0,
  0.014,
);
const beanieInner = ell([0, BRIM - 0.016, 0.012], [HW - 0.006, 0.03, HD - 0.006]);
const beanie = tilted((x, y, z) => {
  const dome = ell([0, BRIM, 0.012 + (y - BRIM) * 0.35], [HW, 0.142, HD])(x, y, z);
  const rib = Math.abs(Math.sin(Math.atan2(x, z - 0.012) * 14)) * 0.0022;
  const crown = smax(dome - rib * ss(0.142, 0.0568, y - BRIM), BRIM - y, 0.006);
  return smax(Math.min(crown, beanieHem(x, y, z) - rib), -beanieInner(x, y, z), 0.004);
});
headPiece(beanie, [-0.13, BRIM - 0.05, -0.14], [0.13, BRIM + 0.17, 0.17], 0.0058, 900, MAT.beanie, WEAR.beanie);
const POM = [0, BRIM + 0.137, 0.068];
const pom = (x, y, z) => Math.hypot(x - POM[0], y - POM[1], z - POM[2]) - 0.034 - noise(x * 150, y * 150, z * 150) * 0.004;
headPiece(pom, sub(POM, [0.05, 0.05, 0.05]), add(POM, [0.05, 0.05, 0.05]), 0.0056, 200, MAT.pom, WEAR.beanie);

const HELMET_Y = 0.139;
const HELMET_R = [0.117, 0.118, 0.126];
const shell = ell([0, HELMET_Y, 0.01], HELMET_R);
const earCup = ell([HELMET_R[0] - 0.012, HELMET_Y - 0.058, 0.02], [0.018, 0.042, 0.04]);
const vent = cone([0.03, HELMET_Y + HELMET_R[1], -0.05], [0.036, HELMET_Y + HELMET_R[1] - 0.004, 0.05], 0.0075, 0.0075);
const helmet = (x, y, z) => {
  const ax = Math.abs(x);
  const low = z < 0 ? HELMET_Y + 0.012 : mix(HELMET_Y + 0.012, HELMET_Y - 0.05, ss(0, 0.07, z));
  return smin(smax(smax(shell(x, y, z), low - y, 0.01), -vent(ax, y, z), 0.004), earCup(ax, y, z), 0.014);
};
headPiece(helmet, [-0.14, HELMET_Y - 0.12, -0.14], [0.14, HELMET_Y + 0.14, 0.15], 0.0062, 700, MAT.helmet, WEAR.helmet);
const GOGGLE_Y = EYE[1] + 0.004;
const gogglesOuter = ell([0, GOGGLE_Y, 0.016], [HELMET_R[0] - 0.004, 0.2, HELMET_R[2] - 0.002]);
const gogglesInner = ell([0, GOGGLE_Y, 0.016], [HELMET_R[0] - 0.026, 0.2, HELMET_R[2] - 0.026]);
const goggles = (x, y, z) => {
  const half = 0.036 - 0.12 * Math.max(0, Math.abs(x) - 0.055);
  const noseRoom = Math.hypot(x / 0.021, (y - GOGGLE_Y + 0.036) / 0.029) * 0.021 - 0.021;
  const band = smax(Math.abs(y - GOGGLE_Y) - half, -noseRoom, 0.006);
  return smax(smax(smax(gogglesOuter(x, y, z), -gogglesInner(x, y, z), 0.004), band, 0.012), z + 0.022, 0.01);
};
headPiece(goggles, [-0.14, GOGGLE_Y - 0.06, -0.15], [0.14, GOGGLE_Y + 0.06, 0], 0.0056, 260, MAT.lens, WEAR.goggles);
const STRAP_Y = GOGGLE_Y + 0.006;
const strapOuter = ell([0, STRAP_Y, 0.012], [HELMET_R[0] + 0.003, 0.25, HELMET_R[2] + 0.003]);
const strapInner = ell([0, STRAP_Y, 0.012], [HELMET_R[0] - 0.006, 0.25, HELMET_R[2] - 0.006]);
const strap = (x, y, z) => smax(smax(strapOuter(x, y, z), -strapInner(x, y, z), 0.002), smax(Math.abs(y - STRAP_Y) - 0.0135, -0.03 - z, 0.004), 0.004);
headPiece(strap, [-0.14, GOGGLE_Y - 0.02, -0.05], [0.14, GOGGLE_Y + 0.03, 0.15], 0.0052, 220, MAT.dark, WEAR.goggles, { small: true });

const furCrown = loft(
  [
    [BRIM, HW + 0.004, HD + 0.004, 2.2, 0.012],
    [BRIM + 0.07, HW + 0.002, HD, 2.2, 0.014],
    [BRIM + 0.1, HW - 0.02, HD - 0.02, 2.2, 0.016],
  ],
  0,
  0,
  0.025,
);
const furBand = loft(
  [
    [BRIM - 0.008, HW + 0.02, HD + 0.018, 2.1, 0.01],
    [BRIM + 0.045, HW + 0.022, HD + 0.02, 2.1, 0.01],
  ],
  0,
  0,
  0.018,
);
const earFlap = ell([HW + 0.008, BRIM - 0.045, 0.022], [0.018, 0.058, 0.04]);
const furNape = loft(
  [
    [BRIM - 0.085, HW + 0.004, HD + 0.002, 2.1, 0.01],
    [BRIM + 0.01, HW + 0.012, HD + 0.01, 2.1, 0.01],
  ],
  0,
  0,
  0.018,
);
const napeInner = ell([0, BRIM - 0.05, 0.008], [HW - 0.012, 0.09, HD - 0.012]);
const furInner = ell([0, BRIM - 0.018, 0.01], [HW - 0.004, 0.034, HD - 0.004]);
const furHat = tilted((x, y, z) => {
  const tufts = noise(x * 70, y * 70, z * 70) * 0.004 + noise(x * 34, y * 34, z * 34) * 0.004;
  const flaps = smin(earFlap(Math.abs(x), y, z), smax(smax(furNape(x, y, z), -napeInner(x, y, z), 0.006), 0.02 - z, 0.01), 0.02);
  return smax(smin(Math.min(furCrown(x, y, z), furBand(x, y, z)), flaps, 0.02) - tufts, -furInner(x, y, z), 0.004);
});
headPiece(furHat, [-0.15, BRIM - 0.13, -0.15], [0.15, BRIM + 0.13, 0.16], 0.0065, 760, MAT.fur, WEAR.furHat);

const capDome = ell([0, BRIM - 0.012, 0.012], [HW + 0.001, 0.112, HD + 0.001]);
const capBill = ell([0, BRIM + 0.002, -0.128], [0.074, 0.009, 0.07], -0.22);
const cap = (x, y, z) =>
  smin(smax(smax(capDome(x, y, z), BRIM - 0.012 - y, 0.004), -capDome(x * 1.08, y + 0.012, z * 1.08), 0.004), smax(capBill(x, y, z), z + 0.07, 0.01), 0.012);
headPiece(cap, [-0.13, BRIM - 0.05, -0.215], [0.13, BRIM + 0.12, 0.14], 0.0056, 820, MAT.beanie, WEAR.cap);
const bandOuter = loft(
  [
    [BRIM - 0.016, HW + 0.007, HD + 0.007, 2, 0.01],
    [BRIM + 0.032, HW + 0.005, HD + 0.005, 2, 0.012],
  ],
  0,
  0,
  0.008,
);
const bandInner = ell([0, BRIM + 0.008, 0.011], [HW - 0.004, 0.3, HD - 0.004]);
headPiece(
  tilted((x, y, z) => smax(bandOuter(x, y, z), -bandInner(x, y, z), 0.004)),
  [-0.13, BRIM - 0.06, -0.14],
  [0.13, BRIM + 0.07, 0.15],
  0.0052,
  380,
  MAT.beanie,
  WEAR.headband,
);
const hoodOuter = ell([0, 0.112, 0.022], [0.128, 0.158, 0.136], 0.12);
const hoodInner = ell([0, 0.112, 0.006], [0.112, 0.143, 0.132], 0.12);
const hoodUp = (x, y, z) => smax(smax(hoodOuter(x, y, z), -hoodInner(x, y, z), 0.012), smax(-0.07 + 0.25 * (y - 0.12) - z, -0.05 - y, 0.01), 0.014);
headPiece(hoodUp, [-0.15, -0.07, -0.14], [0.15, 0.29, 0.18], 0.0064, 640, MAT.beanie, WEAR.hood);
const rims = (x, y, z) => {
  const ax = Math.abs(x);
  const at = -0.111 + ax * ax * 4;
  const ring = Math.hypot(Math.hypot((ax - 0.035) * 0.92, y - 0.104) - 0.0255, z - at) - 0.0032;
  return Math.min(ring, Math.hypot(Math.max(0, ax - 0.0095), y - 0.109, z + 0.111) - 0.003, temple(ax, y, z));
};
const temple = cone([0.061, 0.11, -0.096], [0.0915, 0.113, 0.004], 0.0032, 0.0032);
headPiece(rims, [-0.11, 0.07, -0.125], [0.11, 0.14, 0.015], 0.0027, 420, MAT.dark, WEAR.glasses, { small: true, err: 0.01 });

// ---- scarf, hood fur, backpack -----------------------------------------------------------------------------------

function trunkDepth(y, dir) {
  let z = 0;
  while (z < 0.4 && trunk(0, y, z * dir) < 0) z += 0.003;
  return z;
}
const SCARF = [0.118, 0.114, 0.034];
const SCARF_Y = t(0.545);
const chest = Array.from({ length: 61 }, (_, i) => trunkDepth(t(0.2 + i * 0.005), -1));
const chestAt = (y) => {
  const at = clamp((y - t(0.2)) / 0.005, 0, 59.99);
  return mix(chest[Math.floor(at)], chest[Math.floor(at) + 1], at % 1);
};
/** An end of the scarf hanging down the chest: where its middle is, how wide, how low it reaches and how far it stands off. */
const scarfEnd = (middle, slant, half, low, off) => (x, y, z) => {
  const down = SCARF_Y - y;
  const dx = Math.abs(x - middle - slant * down) - half * (0.86 + 0.9 * down);
  const dy = Math.abs(y - (t(low) + SCARF_Y) / 2) - (SCARF_Y - t(low)) / 2;
  const dz = Math.abs(z + chestAt(y) + off + 0.004 * Math.cos((x - middle) * 90)) - 0.009;
  return smax(smax(dx, dz, 0.012), dy, 0.006);
};
const scarfEnds = [scarfEnd(0.03, 0.05, 0.034, 0.25, 0.026), scarfEnd(0.004, -0.2, 0.031, 0.315, 0.01)];
const scarf = (x, y, z) => {
  const around = Math.atan2(x, -z);
  const q = Math.hypot(x / SCARF[0], z / SCARF[1]);
  const ring = Math.hypot((q - 1) * SCARF[1], (y - SCARF_Y + 0.012 * Math.cos(around)) * 0.85) - SCARF[2] - Math.sin(around * 7 + y * 60) * 0.0022;
  return smin(ring, Math.min(scarfEnds[0](x, y, z), scarfEnds[1](x, y, z)), 0.014);
};
piece(scarf, [-0.24, t(0.235), -0.31], [0.24, SCARF_Y + 0.08, 0.24], 0.0072, 900, MAT.scarf, WEAR.scarf, neckBlend(0.15), { err: 0.02 });
const RUFF_Y = t(0.57);
const ruff = (x, y, z) => {
  const q = Math.hypot(x / (SCARF[0] + 0.006), (z - 0.022) / (SCARF[1] + 0.014));
  const front = ss(-0.05, -0.1, z);
  return Math.hypot((q - 1) * SCARF[0], y - RUFF_Y - z * 0.25) - SCARF[2] * 1.15 * (1 - 0.3 * front) - noise(x * 60, y * 60, z * 60) * 0.006;
};
piece(ruff, [-0.26, RUFF_Y - 0.1, -0.24], [0.26, RUFF_Y + 0.13, 0.28], 0.0085, 420, MAT.fur, SHOW.furTrim, neckBlend(0.2));
const back = trunkDepth(t(0.2), 1);
const packBody = rbox([0, t(0.2), back + 0.058], [0.125, 0.185, 0.07], 0.045, -0.04);
const packPocket = rbox([0, t(0.12), back + 0.13], [0.085, 0.075, 0.026], 0.02);
const packLid = ell([0, t(0.375), back + 0.055], [0.118, 0.032, 0.076]);
const pack = (x, y, z) => Math.min(smin(packBody(x, y, z), packPocket(x, y, z), 0.008), packLid(x, y, z)) - noise(x * 20, y * 20, z * 20) * 0.002;
piece(pack, [-0.16, t(-0.03), back - 0.04], [0.16, t(0.44), back + 0.18], 0.0085, 420, MAT.pack, SHOW.pack, torsoWeights);
// Over the shoulder, down the chest and back under the arm to the foot of the pack.
const STRAP = [
  [0.096, t(0.36), back],
  [0.112, t(0.47), 0.03],
  [0.106, t(0.43), -0.07],
  [0.1, t(0.3), -0.13],
  [0.118, t(0.17), -0.12],
  [0.17, t(0.1), -0.02],
  [0.15, t(0.07), 0.09],
  [0.1, t(0.05), back + 0.02],
];
const strapCloth = (x, y, z) => {
  const upper = smin(smin(trunk(x, y, z), slope(x, y, z), 0.05), upperSleeve(x, y, z), 0.055);
  return smin(upper, smin(hoodTop(x, y, z), hoodTail(x, y, z), 0.06), 0.022) - 0.008;
};
const ontoCloth = (p) => {
  let q = p;
  for (let i = 0; i < 12; i++) {
    const d = strapCloth(...q);
    const out = [0, 1, 2].map((k) => strapCloth(...q.map((v, j) => v + (j === k ? 0.002 : 0))) - d);
    q = sub(q, mul(out, d / Math.hypot(...out)));
  }
  return q;
};
const strapPoints = STRAP.slice(1).flatMap((p, i) => [0, 0.25, 0.5, 0.75].map((k) => ontoCloth(add(STRAP[i], mul(sub(p, STRAP[i]), k)))));
const strapPath = strapPoints.slice(1).map((p, i) => cone(strapPoints[i], p, 0, 0));
const packStraps = (x, y, z) => {
  const ax = Math.abs(x);
  const wide = mix(0.011, 0.018, ss(t(0.1), t(0.24), y));
  return smax(strapPath.reduce((d, f) => Math.min(d, f(ax, y, z)), 1) - wide, Math.abs(strapCloth(ax, y, z)) - 0.0085, 0.004);
};
piece(packStraps, [-0.2, t(0), -0.27], [0.2, t(0.56), 0.24], 0.0058, 760, MAT.dark, SHOW.pack, torsoWeights, { small: true, err: 0.015 });

export { pieces };
/** The parts a hand or a carried thing must stay out of, each by the bone it moves with. */
export const solids = {
  chest: (x, y, z) => smin(smin(trunk(x, y, z), slope(Math.abs(x), y, z), 0.05), smin(hoodTop(x, y, z), hoodTail(x, y, z), 0.06), 0.022),
  slimChest: slimTrunk,
  pack: (x, y, z) => Math.min(packBody(x, y, z), packPocket(x, y, z)),
  skull: inHead(skull),
  beanie: inHead((x, y, z) => Math.min(tilted(ell([0, BRIM, 0.012], [HW, 0.142, HD]))(x, y, z), beanieHem(x, y + z * 0.16, z))),
  helmet: inHead(shell),
  furHat: inHead(tilted((x, y, z) => Math.min(furCrown(x, y, z), furBand(x, y, z), earFlap(Math.abs(x), y, z)))),
  upperArm: upperSleeve,
  foreArm: lowerSleeve,
  thigh: thighCloth,
  shin: (x, y, z) => Math.min(shinUpper(x, y, z), shinLower(x, y, z)),
};
export const joints = {
  ...SKELETON,
  arm: ARM,
  leg: LEG,
  shoulder,
  elbow,
  wrist,
  hipAt: hip,
  knee,
  ankle,
  torsoY: T0,
  neckY,
  eye: eyes.centre,
  eyeR: eyes.radius,
  fingers: { knuckle: 0.086 * HAND_SIZE, middle: 0.115 * HAND_SIZE, thumb: -0.0463 * HAND_SIZE },
};
