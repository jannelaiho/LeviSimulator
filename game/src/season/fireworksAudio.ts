import { defSfx, sfxBurst as burst, sfxTone as tone } from "../audio/sfx";
import { rnd } from "../audio/engine";

defSfx("fwBoom", 6, 1.8, (e, t, out, g, p, v) => {
  const big = 0.7 + 0.3 * v;
  tone(e, t, out, "sine", 62 * p, 0.95 * g * big, 0.004, 0.55, 28);
  burst(e, t, out, "lowpass", 900 * p, 0.6, 0.75 * g * big, 0.003, 0.18, true);
  burst(e, t + 0.02, out, "lowpass", 260 * p, 0.7, 0.55 * g * big, 0.05, 1.6, true);
  burst(e, t + 0.01, out, "bandpass", 1800 * p, 0.8, 0.6 * g * big, 0.002, 0.3);
  const echo = rnd(0.7, 1.4);
  tone(e, t + echo, out, "sine", 55 * p, 0.25 * g * big, 0.02, 0.6, 30);
  burst(e, t + echo, out, "lowpass", 220 * p, 0.7, 0.25 * g * big, 0.08, 1.2, true);
});

defSfx("fwBoomFar", 2, 1, (e, t, out, g, p, v) => {
  const big = 0.7 + 0.3 * v;
  tone(e, t, out, "sine", 62 * p, 0.95 * g * big, 0.004, 0.55, 28);
  burst(e, t, out, "lowpass", 900 * p, 0.6, 0.75 * g * big, 0.003, 0.18, true);
  burst(e, t + 0.01, out, "bandpass", 1800 * p, 0.8, 0.6 * g * big, 0.002, 0.3);
  const echo = rnd(0.6, 0.9);
  const roll = e.gain(0, out);
  e.env(roll.gain, t + 0.02, 0.55 * g * big, 0.05, echo - 0.1);
  roll.gain.exponentialRampToValueAtTime(0.3 * g * big, t + echo);
  roll.gain.exponentialRampToValueAtTime(0.0001, t + echo + 0.55);
  e.noise(t + 0.02, echo + 0.55, e.filter("lowpass", 250 * p, 0.7, roll), true);
});

defSfx("fwLaunch", 2, 0.5, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 140 * p, 0.6 * g, 0.003, 0.22, 48);
  burst(e, t, out, "lowpass", 700 * p, 0.8, 0.5 * g, 0.002, 0.12, true);
  burst(e, t + 0.03, out, "bandpass", 2400 * p, 1.2, 0.08 * g, 0.01, 0.5);
});

defSfx("fwCrackle", 3, 2.0, (e, t, out, g, p) => {
  for (const [f, at] of [
    [1800, 0],
    [2700, 0.07],
    [3900, 0.14],
  ]) {
    const pops = e.gain(0, out);
    pops.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 8; i++) {
      const s = t + at + i * 0.21 + rnd(0, 0.15);
      pops.gain.setValueAtTime(rnd(1, 2.8) * g, s);
      pops.gain.exponentialRampToValueAtTime(0.0001, s + rnd(0.015, 0.05));
    }
    e.noise(t, 1.9, e.filter("bandpass", f * p, 3, pops));
  }
});

defSfx("fwWhistle", 2, 2.0, (e, t, out, g, p) => {
  const o = tone(e, t, out, "sine", 2300 * p, 0.12 * g, 0.05, 1.5, 900 * p);
  o.detune.setValueAtTime(0, t);
  for (let k = 1; k < 12; k++) o.detune.linearRampToValueAtTime(k % 2 ? 40 : -40, t + k * 0.12);
  burst(e, t, out, "highpass", 3000 * p, 0.7, 0.05 * g, 0.05, 1.4);
});

defSfx("fwCrackleFar", 1, 2.0, (e, t, out, g, p) => {
  const pops = e.gain(0, out);
  pops.gain.setValueAtTime(0.0001, t);
  let s = t;
  for (let i = 0; i < 20; i++) {
    s += rnd(0.03, 0.14);
    pops.gain.setValueAtTime(rnd(0.9, 2.4) * g, s);
    pops.gain.exponentialRampToValueAtTime(0.0001, s + rnd(0.015, 0.03));
  }
  e.noise(t, 1.9, e.filter("bandpass", 2600 * p, 1.1, pops));
});
