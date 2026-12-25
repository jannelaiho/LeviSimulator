export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

export const pickAt = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))];

export const smooth = (t: number): number => t * t * (3 - 2 * t);

export const smooth01 = (t: number): number => smooth(clamp01(t));

export const smoothstep = (from: number, to: number, x: number): number => smooth01((x - from) / (to - from));

export const angleDiff = (from: number, to: number): number => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export const wrapAngle = (a: number): number => angleDiff(0, a);

/** The angle `k` of the way from one heading to another, the short way round. */
export const turnedTo = (from: number, to: number, k: number): number => from + angleDiff(from, to) * Math.max(0, Math.min(1, k));
