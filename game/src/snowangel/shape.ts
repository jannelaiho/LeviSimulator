import { ARM_HIGH, ARM_LOW, LEG_WIDE } from "./pose";

export const MARK_W = 2.2;
export const MARK_L = 2.3;
/** The feet lie this far from the near end of the mark. */
export const FEET_M = 0.22;
export const TEXELS = 128;

const HIP_X = 0.09;
const HIP_V = 0.9;
const LEG_M = 0.86;
const LEG_R = 0.09;
const SHOULDER_X = 0.19;
const SHOULDER_V = 1.4;
const ARM_M = 0.6;
const ARM_R = 0.075;
const TORSO_R = 0.2;
const HEAD_V = 1.62;
const HEAD_R = 0.135;
const EDGE_M = 0.05;
const LIP_M = 0.09;
const SD_RANGE_M = 0.16;
const LIMB_DEEP = 0.72;
const FIRST = 0.12;

export interface Texel {
  /** how deep the snow is pressed, 0 to 1 */
  deep: number;
  /** the rim of snow pushed up around the shape, 0 to 1 */
  lip: number;
  /** how much of the first sweep is done when this place is reached, 0 to 1 */
  when: number;
  /** metres outside the shape, negative inside */
  sd: number;
}

const clamp01 = (k: number): number => (k < 0 ? 0 : k > 1 ? 1 : k);
const smoothstep = (a: number, b: number, x: number): number => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** A limb swung about its joint from `low` to `high` radians away from the feet: metres outside it, and the angle of its nearest position. */
function swung(
  x: number,
  v: number,
  jointX: number,
  jointV: number,
  length: number,
  r: number,
  low: number,
  high: number,
  out: { sd: number; angle: number },
): void {
  const dx = Math.abs(x) - jointX;
  const dv = jointV - v;
  const angle = Math.min(high, Math.max(low, Math.atan2(dx, dv)));
  const ax = Math.sin(angle);
  const av = Math.cos(angle);
  const along = Math.min(length, Math.max(0, dx * ax + dv * av));
  out.sd = Math.hypot(dx - ax * along, dv - av * along) - r;
  out.angle = angle;
}

const whenAt = (angle: number, low: number, high: number): number => FIRST + ((1 - FIRST) * Math.acos(1 - 2 * clamp01((angle - low) / (high - low)))) / Math.PI;

const limb = { sd: 0, angle: 0 };

/** The mark at `x` metres to a side of the body's line and `v` metres from the feet towards the head. */
export function angelAt(x: number, v: number, out: Texel): Texel {
  const torso = Math.hypot(x, v - Math.min(SHOULDER_V - 0.04, Math.max(HIP_V + 0.06, v))) - TORSO_R;
  const head = Math.hypot(x, v - HEAD_V) - HEAD_R;
  let sd = Math.min(torso, head);
  let when = 0;
  let deep = 1;
  swung(x, v, SHOULDER_X, SHOULDER_V, ARM_M, ARM_R, ARM_LOW, ARM_HIGH, limb);
  if (limb.sd < sd) {
    sd = limb.sd;
    when = whenAt(limb.angle, ARM_LOW, ARM_HIGH);
    deep = LIMB_DEEP * (0.95 + 0.05 * Math.cos(limb.angle * 13));
  }
  swung(x, v, HIP_X, HIP_V, LEG_M, LEG_R, 0, LEG_WIDE, limb);
  if (limb.sd < sd) {
    sd = limb.sd;
    when = whenAt(limb.angle, 0, LEG_WIDE);
    deep = LIMB_DEEP + 0.14;
  }
  out.sd = sd;
  out.when = when;
  out.deep = deep * (1 - smoothstep(-EDGE_M, EDGE_M * 0.4, sd));
  out.lip = smoothstep(-EDGE_M * 0.5, EDGE_M * 0.5, sd) * (1 - smoothstep(EDGE_M * 0.5, LIP_M, sd));
  return out;
}

/** RGBA per texel: depth, rim, when it is reached, and the distance to the outline (128 on it, `SD_RANGE_M` to either end). */
export function angelPixels(): Uint8Array {
  const px = new Uint8Array(TEXELS * TEXELS * 4);
  const t: Texel = { deep: 0, lip: 0, when: 0, sd: 0 };
  for (let j = 0; j < TEXELS; j++)
    for (let i = 0; i < TEXELS; i++) {
      angelAt(((i + 0.5) / TEXELS - 0.5) * MARK_W, ((j + 0.5) / TEXELS) * MARK_L - FEET_M, t);
      const o = (j * TEXELS + i) * 4;
      px[o] = Math.round(t.deep * 255);
      px[o + 1] = Math.round(t.lip * 255);
      px[o + 2] = Math.round(t.when * 255);
      px[o + 3] = Math.round(clamp01(0.5 + t.sd / (2 * SD_RANGE_M)) * 255);
    }
  return px;
}

export const SD_RANGE = SD_RANGE_M;
