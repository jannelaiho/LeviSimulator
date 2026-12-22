import { rnd } from "./engine";
import { defSfx, sfxBurst as burst, sfxTone as tone, sfxVoice as voice } from "./sfx";

defSfx("droneHum", 3, 2.5, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 950 * p, 0.8, gg);
  for (const f of [196, 203, 311]) e.osc("sawtooth", f * p * rnd(0.985, 1.015), t, 2.4, bp);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.16 * g, t + 0.6);
  gg.gain.setValueAtTime(0.16 * g, t + 1.8);
  gg.gain.linearRampToValueAtTime(0.0001, t + 2.4);
});

defSfx("crank", 3, 2.2, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  const lp = e.filter("lowpass", 900 * p, 2, gg);
  const o = e.osc("sawtooth", 78 * p, t, 2, lp);
  o.frequency.linearRampToValueAtTime(52 * p, t + 1.9);
  const grind = e.filter("bandpass", 1700 * p, 1.5, e.gain(0.35, gg));
  for (const d of [0, 0.95]) e.noise(t + d, 0.95, grind);
  gg.gain.setValueAtTime(0.0001, t);
  let s = t + 0.02;
  for (let i = 0; i < 9; i++) {
    const beat = 0.13 + i * 0.018;
    gg.gain.linearRampToValueAtTime(0.32 * g * (1 - i * 0.05), s + beat * 0.35);
    gg.gain.linearRampToValueAtTime(0.05 * g, s + beat);
    s += beat;
  }
  gg.gain.linearRampToValueAtTime(0.0001, s + 0.08);
});

defSfx("zap", 7, 0.6, (e, t, out, g, p) => {
  tone(e, t, out, "square", 100 * p, 0.09 * g, 0.002, 0.22);
  for (let i = 0; i < 6; i++) burst(e, t + i * rnd(0.02, 0.07), out, "highpass", rnd(2400, 5200) * p, 0.8, rnd(0.15, 0.4) * g, 0.001, rnd(0.008, 0.03));
});

defSfx("saw", 2, 0.6, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  const teeth = e.gain(0.55, gg);
  const bp = e.filter("bandpass", 1500 * p, 1.6, teeth);
  bp.frequency.linearRampToValueAtTime(2300 * p, t + 0.4);
  e.osc("square", 72 * p, t, 0.5, e.gain(0.45, teeth.gain));
  e.noise(t, 0.5, bp);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.5 * g, t + 0.12);
  gg.gain.linearRampToValueAtTime(0.4 * g, t + 0.32);
  gg.gain.linearRampToValueAtTime(0.0001, t + 0.48);
});

defSfx("hoho", 3, 1.6, (e, t, out, g, p, v) => {
  for (let i = 0; i < 3; i++) {
    const cracked = v === 1 && i === 1;
    const f = (cracked ? 265 : 122 - i * 7) * p;
    voice(e, t + i * 0.4, out, f, f * (cracked ? 0.6 : 0.82), 480, 860, 0.95 * g, 0.34);
  }
});

defSfx("hail", 2, 1.2, (e, t, out, g, p) => {
  voice(e, t, out, 250 * p, 290 * p, 560, 1750, 1.1 * g, 0.26);
  voice(e, t + 0.28, out, 370 * p, 250 * p, 480, 900, g, 0.75);
});

defSfx("sob", 4, 1.5, (e, t, out, g, p) => {
  for (let i = 0; i < 3; i++) voice(e, t + i * 0.27, out, (430 - i * 25) * p, (330 - i * 25) * p, 650, 1400, (0.8 - i * 0.16) * g, 0.2);
  burst(e, t + 0.9, out, "bandpass", 1500 * p, 1.2, 0.09 * g, 0.2, 0.3);
});

defSfx("splat", 4, 0.6, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 130 * p, 0.45 * g, 0.003, 0.14, 48);
  burst(e, t, out, "lowpass", 850 * p, 1.5, 0.7 * g, 0.003, 0.2);
  for (const d of [0.09, 0.19]) burst(e, t + d, out, "bandpass", rnd(900, 1600) * p, 4, 0.2 * g, 0.006, 0.07);
});

defSfx("ufoHum", 4, 4.6, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  e.osc("sine", 82 * p, t, 4.5, e.gain(0.6, gg));
  e.osc("triangle", 123.5 * p, t, 4.5, e.gain(0.3, gg));
  const o = e.osc("sine", 390 * p, t, 4.5, e.gain(0.16, gg));
  o.frequency.linearRampToValueAtTime(470 * p, t + 2.2);
  o.frequency.linearRampToValueAtTime(390 * p, t + 4.5);
  e.osc("sine", 5.2, t, 4.5, e.gain(11, o.frequency));
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.7 * g, t + 1.3);
  gg.gain.setValueAtTime(0.7 * g, t + 3.2);
  gg.gain.linearRampToValueAtTime(0.0001, t + 4.5);
});
