const CLICK = 14000;
const LOUDNESS_S = 0.25;

/** Loudness in dB for every quarter of a second, and how many times the sound jumps as a click does. */
export function listenTo(samples, rate) {
  const step = Math.round(rate * LOUDNESS_S);
  const loudness = [];
  for (let i = 0; i + step <= samples.length; i += step) {
    const power = samples.subarray(i, i + step).reduce((sum, v) => sum + (v / 32768) ** 2, 0) / step;
    loudness.push(Math.round(10 * Math.log10(power + 1e-10)));
  }
  const clicks = samples.reduce((n, v, i) => n + (i > 0 && Math.abs(v - samples[i - 1]) > CLICK ? 1 : 0), 0);
  return { loudness: loudness.join(" "), clicks };
}
