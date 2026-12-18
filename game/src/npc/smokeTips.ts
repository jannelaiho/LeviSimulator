export const CIG_MAX = 32;
export const cigTips = { n: 0, d: new Float32Array(CIG_MAX * 8) };

export function pushCigTip(x: number, y: number, z: number, level: number, mx: number, my: number, mz: number, puff: number): void {
  if (cigTips.n >= CIG_MAX) return;
  const o = cigTips.n++ * 8;
  const d = cigTips.d;
  d[o] = x;
  d[o + 1] = y;
  d[o + 2] = z;
  d[o + 3] = level;
  d[o + 4] = mx;
  d[o + 5] = my;
  d[o + 6] = mz;
  d[o + 7] = puff;
}
