// No imports, so that a page can be given these functions too.

const biquad = (x, [b0, b1, b2, a1, a2]) => {
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
};
const powerDb = (p) => (p > 1e-12 ? 10 * Math.log10(p) : -120);

/** Loudness (ITU-R BS.1770 K-weighting) of the loudest `windowS` seconds and of the whole, and the sample peak, in dB. */
export function loudness(channels, rate, windowS = 0.1) {
  const shelf = () => {
    const k = Math.tan((Math.PI * 1681.974450955533) / rate);
    const q = 0.7071752369554196;
    const vh = 10 ** (3.999843853973347 / 20);
    const vb = vh ** 0.4996667741545416;
    const a0 = 1 + k / q + k * k;
    return [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  };
  const highpass = () => {
    const k = Math.tan((Math.PI * 38.13547087602444) / rate);
    const q = 0.5003270373238773;
    const a0 = 1 + k / q + k * k;
    return [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  };
  const power = new Float64Array(channels[0].length);
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
    const y = biquad(biquad(ch, shelf()), highpass());
    for (let i = 0; i < y.length; i++) power[i] += y[i] * y[i];
  }
  const w = Math.min(power.length, Math.round(windowS * rate));
  let sum = 0;
  let best = 0;
  let total = 0;
  for (let i = 0; i < power.length; i++) {
    sum += power[i];
    total += power[i];
    if (i >= w) sum -= power[i - w];
    best = Math.max(best, sum);
  }
  const db = (p) => (p > 1e-12 ? -0.691 + 10 * Math.log10(p) : -120);
  return { loud: db(best / w), mean: db(total / power.length), peak: peak > 1e-6 ? 20 * Math.log10(peak) : -120 };
}

export const OCTAVES_HZ = [125, 250, 500, 1000, 2000, 4000, 8000];

const BUTTERWORTH_4_Q = [0.5411961, 1.306563];

/** The level of each octave of `OCTAVES_HZ`, unweighted, in dB: its loudest `windowS` seconds and the whole. */
export function octaveLevels(channels, rate, windowS = 0.4) {
  const pass = (kind, hz, q) => {
    const w0 = (2 * Math.PI * Math.min(hz, 0.49 * rate)) / rate;
    const cos = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    const edge = kind === "low" ? 1 - cos : 1 + cos;
    return [edge / 2 / a0, ((kind === "low" ? 1 : -1) * edge) / a0, edge / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0];
  };
  const octave = (x, hz) => BUTTERWORTH_4_Q.reduce((y, q) => biquad(biquad(y, pass("high", hz / Math.SQRT2, q)), pass("low", hz * Math.SQRT2, q)), x);
  return OCTAVES_HZ.map((hz) => {
    const n = channels[0].length;
    const w = Math.min(n, Math.round(windowS * rate));
    const power = new Float64Array(n);
    for (const ch of channels) {
      const y = octave(ch, hz);
      for (let i = 0; i < n; i++) power[i] += y[i] * y[i];
    }
    let sum = 0;
    let best = 0;
    let total = 0;
    for (let i = 0; i < n; i++) {
      sum += power[i];
      total += power[i];
      if (i >= w) sum -= power[i - w];
      best = Math.max(best, sum);
    }
    return { hz, loud: powerDb(best / w), mean: powerDb(total / n) };
  });
}

/** How a sound ends: when its last audible sample is, and how loud the final 4 ms before silence are against its peak (dB). */
export function ending(channels, rate) {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  let first = -1;
  let last = -1;
  const n = channels[0].length;
  for (let i = 0; i < n; i++)
    for (const ch of channels)
      if (Math.abs(ch[i]) > peak * 1e-3) {
        if (first < 0) first = i;
        last = i;
      }
  if (last < 0) return { start: 0, end: 0, cut: -120, endless: false };
  let tail = 0;
  const from = Math.max(0, last - Math.round(rate * 0.004));
  for (const ch of channels) for (let i = from; i <= last; i++) tail = Math.max(tail, Math.abs(ch[i]));
  return { start: first / rate, end: last / rate, cut: 20 * Math.log10(tail / peak), endless: last > n - rate * 0.05 };
}

const SPEAKER_HZ = 400;
/** The sound as a phone speaker plays it: everything under 400 Hz taken away. */
export function smallSpeaker(x, rate) {
  const w = (2 * Math.PI * SPEAKER_HZ) / rate;
  const alpha = Math.sin(w) / Math.SQRT2;
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0;
  const b1 = -(1 + cos) / a0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let y = x;
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(y.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const v = b0 * y[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = y[i];
      y2 = y1;
      y1 = v;
      out[i] = v;
    }
    y = out;
  }
  return y;
}
