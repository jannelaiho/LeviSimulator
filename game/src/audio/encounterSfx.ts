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

defSfx("toot", 3, 1, (e, t, out, g, p, v) => {
  const dur = [0.42, 0.75, 0.28][v % 3] * rnd(0.9, 1.1);
  const f = [92, 74, 118][v % 3] * p;
  const gg = e.gain(0, out);
  const flutter = e.gain(0.6, e.filter("lowpass", 620 * p, 1.4, gg));
  const o = e.osc("sawtooth", f, t, dur, flutter);
  o.frequency.linearRampToValueAtTime(f * 1.18, t + dur * 0.3);
  o.frequency.linearRampToValueAtTime(f * 0.72, t + dur);
  e.osc("square", 31 * p, t, dur, e.gain(0.4, flutter.gain));
  e.noise(t, dur, e.filter("bandpass", 480 * p, 0.9, e.gain(0.3, gg)));
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.6 * g, t + 0.03);
  gg.gain.setValueAtTime(0.6 * g, t + dur * 0.6);
  gg.gain.linearRampToValueAtTime(0.0001, t + dur);
});

defSfx("ufoHum", 2, 4.6, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  e.osc("sine", 82 * p, t, 4.5, e.gain(0.6, gg));
  const o = e.osc("sine", 390 * p, t, 4.5, e.gain(0.16, gg));
  for (let i = 1; i <= 24; i++) o.frequency.linearRampToValueAtTime((390 + 80 * Math.sin((i / 24) * Math.PI) + (i % 2 ? 11 : -11)) * p, t + i * 0.1875);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.7 * g, t + 1.3);
  gg.gain.setValueAtTime(0.7 * g, t + 3.2);
  gg.gain.linearRampToValueAtTime(0.0001, t + 4.5);
});

defSfx("pant", 4, 1.3, (e, t, out, g, p) => {
  for (let i = 0; i < 6; i++) {
    const exhale = i % 2 === 0;
    burst(e, t + i * 0.17, out, "bandpass", (exhale ? 1250 : 1900) * p * rnd(0.94, 1.06), 1.6, (exhale ? 0.5 : 0.28) * g, 0.03, 0.09);
  }
});

defSfx("dogTeam", 3, 1.5, (e, t, out, g, p, _v, o) => {
  const pace = Math.min(1, (o.speed ?? 6) / 9);
  const gg = e.gain(0, out);
  e.noise(t, 1.4, e.filter("bandpass", (1500 + 1600 * pace) * p, 0.7, gg));
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime((0.08 + 0.16 * pace) * g, t + 0.25);
  gg.gain.setValueAtTime((0.08 + 0.16 * pace) * g, t + 1.05);
  gg.gain.linearRampToValueAtTime(0.0001, t + 1.4);
  const paws = 5 + Math.round(7 * pace);
  for (let i = 0; i < paws; i++) burst(e, t + (i / paws) * 1.15 + rnd(0, 0.05), out, "lowpass", rnd(420, 760) * p, 0.9, rnd(0.16, 0.3) * g, 0.004, 0.05);
});

defSfx("hoof", 3, 0.35, (e, t, out, g, p) => {
  burst(e, t, out, "lowpass", rnd(300, 420) * p, 1, 0.6 * g, 0.004, 0.1);
  tone(e, t, out, "sine", 95 * p, 0.3 * g, 0.003, 0.08, 55);
  burst(e, t + 0.07, out, "bandpass", rnd(2900, 3500) * p, 7, 0.5 * g, 0.001, 0.014);
});

defSfx("snort", 2, 0.9, (e, t, out, g, p) => {
  burst(e, t, out, "bandpass", 700 * p, 0.8, 0.9 * g, 0.02, 0.16);
  for (let i = 0; i < 6; i++) burst(e, t + 0.14 + i * 0.045, out, "bandpass", (520 - i * 25) * p, 1.2, (0.6 - i * 0.08) * g, 0.006, 0.03);
});

defSfx("bleat", 4, 1.3, (e, t, out, g, p, v) => {
  const f = [205, 168, 236, 150][v % 4] * p;
  const beats = 5 + (v % 3);
  for (let i = 0; i < beats; i++) voice(e, t + i * 0.13, out, f * (1.12 - i * 0.03), f * (0.98 - i * 0.03), 720, 1650, (0.95 - i * 0.09) * g, 0.12);
});

defSfx("cannonHum", 2, 2.8, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  const lp = e.filter("lowpass", 620 * p, 1.2, gg);
  e.osc("sawtooth", 98 * p, t, 2.7, e.gain(0.55, lp));
  e.noise(t, 2.7, e.filter("bandpass", 1250 * p, 0.6, e.gain(0.5, gg)));
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.3 * g, t + 0.7);
  gg.gain.setValueAtTime(0.3 * g, t + 2);
  gg.gain.linearRampToValueAtTime(0.0001, t + 2.7);
});

defSfx("cannonKnock", 7, 1.9, (e, t, out, g, p) => {
  for (let i = 0; i < 4; i++) {
    const at = t + i * 0.13;
    tone(e, at, out, "triangle", (i % 2 ? 205 : 240) * p, 0.55 * g * (1 - i * 0.15), 0.002, 0.11, 120 * p);
  }
  burst(e, t, out, "bandpass", 2100 * p, 3, 0.5 * g, 0.002, 0.07);
  burst(e, t + 0.04, out, "bandpass", 900 * p, 1.1, 0.55 * g, 0.12, 0.6);
  tone(e, t + 0.55, out, "sawtooth", 150 * p, 0.12 * g, 0.4, 0.75, 72 * p);
});
