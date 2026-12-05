/**
 * One-shot sound recipes (procedural). Each recipe declares how many sources it starts (n) and how long it
 * lasts (dur) so the engine can keep the number of simultaneous voices under its cap.
 */
import { rnd, type Engine } from "./engine";

export interface SfxOpts {
  /** linear gain multiplier (default 1) */
  gain?: number;
  /** pitch multiplier (default 1) */
  pitch?: number;
  /** recipe-specific variant (e.g. footstep surface, horn type) */
  variant?: number;
}

type Fn = (e: Engine, t: number, out: AudioNode, g: number, p: number, v: number) => void;
interface Recipe {
  n: number;
  dur: number;
  fn: Fn;
}

const R: Record<string, Recipe> = {};
const def = (name: string, n: number, dur: number, fn: Fn) => (R[name] = { n, dur, fn });

/** Names of all one-shots (for the README / debug). */
export const SFX_NAMES = () => Object.keys(R);
export const hasSfx = (name: string) => name in R;

export function playRecipe(e: Engine, name: string, t: number, out: AudioNode, o: SfxOpts = {}): boolean {
  const r = R[name];
  if (!r) return false;
  if (!e.claim(r.n, r.dur)) return false;
  r.fn(e, t, out, o.gain ?? 1, o.pitch ?? 1, o.variant ?? 0);
  return true;
}

// ---------------------------------------------------------------- shared building blocks

function burst(e: Engine, t: number, out: AudioNode, type: BiquadFilterType, f: number, q: number, peak: number, a: number, d: number, brown = false): void {
  const g = e.gain(0, out);
  const bp = e.filter(type, f, q, g);
  e.env(g.gain, t, peak, a, d);
  e.noise(t, a + d, bp, brown);
}

function tone(e: Engine, t: number, out: AudioNode, type: OscillatorType, f: number, peak: number, a: number, d: number, f2?: number): OscillatorNode {
  const g = e.gain(0, out);
  e.env(g.gain, t, peak, a, d);
  const o = e.osc(type, f, t, a + d, g);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  return o;
}

/** A crude voice: sawtooth through two formant filters. */
function voice(e: Engine, t: number, out: AudioNode, f0: number, f0end: number, F1: number, F2: number, peak: number, dur: number, pulses = 0, pulseRate = 6): void {
  const g = e.gain(0, out);
  const f1 = e.filter("bandpass", F1, 6, g);
  const f2 = e.filter("bandpass", F2, 8, g);
  const pre = e.gain(1);
  pre.connect(f1);
  pre.connect(f2);
  const o = e.osc("sawtooth", f0, t, dur, pre);
  o.frequency.exponentialRampToValueAtTime(f0end, t + dur);
  if (pulses > 0) {
    g.gain.setValueAtTime(0.0001, t);
    const step = 1 / pulseRate;
    for (let i = 0; i < pulses; i++) {
      const s = t + i * step;
      g.gain.exponentialRampToValueAtTime(peak * (1 - i * 0.12), s + step * 0.3);
      g.gain.exponentialRampToValueAtTime(0.0005, s + step * 0.95);
    }
  } else e.env(g.gain, t, peak, dur * 0.25, dur * 0.75);
}

// ---------------------------------------------------------------- player: feet

// v: 0 = dry squeaky road snow (-20 °C), 1 = deep soft snow, 2 = wooden floor, 3 = packed piste, 4 = (banks) snowbank
def("step", 4, 0.3, (e, t, out, g, p, v) => {
  if (v === 4) {
    // (banks) boot punching into a packed plough bank: a dull whump, then the crust and grains compacting
    burst(e, t, out, "lowpass", rnd(320, 480) * p, 0.8, 0.42 * g, 0.012, 0.16, true);
    for (let i = 0; i < 4; i++) burst(e, t + 0.03 + i * rnd(0.018, 0.04), out, "bandpass", rnd(900, 2400) * p, 1.4, 0.12 * g * (1 - i * 0.18), 0.003, rnd(0.03, 0.07));
    tone(e, t + 0.05, out, "triangle", rnd(900, 1300) * p, 0.02 * g, 0.01, 0.05, rnd(700, 1000) * p);
    return;
  }
  if (v === 2) {
    tone(e, t, out, "sine", 110 * p, 0.35 * g, 0.004, 0.08, 60);
    burst(e, t, out, "lowpass", 1400, 0.7, 0.12 * g, 0.002, 0.04);
    return;
  }
  if (v === 1) {
    burst(e, t, out, "lowpass", rnd(500, 800) * p, 0.8, 0.32 * g, 0.03, 0.18, true);
    burst(e, t + 0.03, out, "bandpass", rnd(900, 1300), 1.2, 0.08 * g, 0.02, 0.12);
    return;
  }
  // cold snow: a cluster of tiny crunchy grains plus a squeak
  const n = 3;
  for (let i = 0; i < n; i++) burst(e, t + i * rnd(0.012, 0.03), out, "bandpass", rnd(1800, 4200) * p, 1.6, (v === 3 ? 0.14 : 0.2) * g, 0.002, rnd(0.02, 0.05));
  if (v === 0) tone(e, t + 0.02, out, "triangle", rnd(1300, 2100) * p, 0.035 * g, 0.01, 0.06, rnd(1500, 2400) * p);
});

def("breath", 1, 0.6, (e, t, out, g, p, v) => {
  burst(e, t, out, "bandpass", (v ? 1500 : 900) * p, 1.2, 0.07 * g, 0.12, v ? 0.3 : 0.4);
});

// ---------------------------------------------------------------- player: skis

def("pole", 2, 0.2, (e, t, out, g, p) => {
  burst(e, t, out, "bandpass", 3200 * p, 3, 0.15 * g, 0.001, 0.03);
  burst(e, t, out, "lowpass", 700, 0.7, 0.18 * g, 0.004, 0.08, true);
});

def("whoosh", 1, 0.6, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 300 * p, 1.4, gg);
  bp.frequency.exponentialRampToValueAtTime(2600 * p, t + 0.4);
  e.env(gg.gain, t, 0.35 * g, 0.12, 0.4);
  e.noise(t, 0.55, bp);
});

def("land", 3, 0.5, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 90 * p, 0.7 * g, 0.004, 0.18, 38);
  burst(e, t, out, "lowpass", 900, 0.7, 0.5 * g, 0.004, 0.3, true);
  burst(e, t + 0.01, out, "bandpass", 2500, 1, 0.12 * g, 0.004, 0.15);
});

def("tumble", 8, 1.3, (e, t, out, g) => {
  for (let i = 0; i < 4; i++) {
    const s = t + i * rnd(0.18, 0.28);
    tone(e, s, out, "sine", rnd(70, 110), 0.55 * g * (1 - i * 0.15), 0.004, 0.15, 40);
    burst(e, s, out, "lowpass", rnd(600, 1200), 0.7, 0.4 * g * (1 - i * 0.15), 0.01, 0.22, true);
  }
});

def("clatter", 8, 0.9, (e, t, out, g) => {
  for (let i = 0; i < 4; i++) {
    const s = t + i * rnd(0.07, 0.16);
    burst(e, s, out, "bandpass", rnd(2500, 4200), 4, 0.25 * g, 0.001, 0.06);
    tone(e, s, out, "square", rnd(900, 1800), 0.03 * g, 0.001, 0.09);
  }
});

def("groan", 1, 1.2, (e, t, out, g, p) => {
  voice(e, t, out, 150 * p, 95 * p, 620, 1050, 0.5 * g, 1.1);
});

def("scrape", 1, 0.6, (e, t, out, g, p) => {
  burst(e, t, out, "bandpass", 2200 * p, 2, 0.25 * g, 0.03, 0.5);
});

// ---------------------------------------------------------------- lifts

def("clack", 4, 0.6, (e, t, out, g, p) => {
  for (const d of [0, 0.14]) {
    tone(e, t + d, out, "triangle", 640 * p, 0.12 * g, 0.002, 0.25);
    burst(e, t + d, out, "bandpass", 900 * p, 3, 0.35 * g, 0.002, 0.08);
  }
});

def("clunk", 3, 0.6, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 95 * p, 0.6 * g, 0.003, 0.2, 60);
  tone(e, t, out, "triangle", 262 * p, 0.12 * g, 0.002, 0.4);
  burst(e, t, out, "bandpass", 450, 2, 0.4 * g, 0.002, 0.1);
});

def("creak", 1, 1.2, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", rnd(700, 1300) * p, 7, gg);
  const o = e.osc("sawtooth", rnd(16, 24), t, 1, bp);
  o.frequency.linearRampToValueAtTime(rnd(26, 40), t + 0.5);
  o.frequency.linearRampToValueAtTime(rnd(14, 22), t + 1);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.4 * g, t + 0.3);
  gg.gain.linearRampToValueAtTime(0.25 * g, t + 0.7);
  gg.gain.linearRampToValueAtTime(0.0001, t + 1);
});

def("gondolaDoor", 3, 1.0, (e, t, out, g) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 900, 2, gg);
  bp.frequency.linearRampToValueAtTime(1800, t + 0.55);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.18 * g, t + 0.1);
  gg.gain.linearRampToValueAtTime(0.0001, t + 0.6);
  e.noise(t, 0.6, bp);
  tone(e, t + 0.6, out, "sine", 120, 0.5 * g, 0.003, 0.15, 70);
  burst(e, t + 0.6, out, "bandpass", 1200, 2, 0.3 * g, 0.002, 0.08);
});

// ---------------------------------------------------------------- nature

def("treeCrack", 2, 0.8, (e, t, out, g) => {
  burst(e, t, out, "bandpass", rnd(1200, 2400), 1.5, 0.9 * g, 0.001, 0.05);
  burst(e, t + 0.005, out, "lowpass", 300, 0.7, 0.6 * g, 0.003, 0.5, true);
});

def("raven", 6, 1.6, (e, t, out, g, p) => {
  const calls = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < calls; i++) {
    const s = t + i * rnd(0.38, 0.5);
    const gg = e.gain(0, out);
    const bp = e.filter("bandpass", 1100 * p, 2.2, gg);
    const o = e.osc("sawtooth", 430 * p, s, 0.28, bp);
    o.frequency.linearRampToValueAtTime(360 * p, s + 0.28);
    gg.gain.setValueAtTime(0.0001, s);
    gg.gain.linearRampToValueAtTime(0.5 * g, s + 0.03);
    // rough, croaky amplitude flutter
    for (let k = 0; k < 9; k++) gg.gain.setValueAtTime((k % 2 ? 0.25 : 0.5) * g, s + 0.03 + k * 0.024);
    gg.gain.linearRampToValueAtTime(0.0001, s + 0.3);
  }
});

def("dogHowl", 2, 3.0, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  const lp = e.filter("lowpass", 1400, 0.7, gg);
  const o = e.osc("triangle", 420 * p, t, 2.8, lp);
  o.frequency.linearRampToValueAtTime(640 * p, t + 0.6);
  o.frequency.linearRampToValueAtTime(600 * p, t + 1.8);
  o.frequency.linearRampToValueAtTime(430 * p, t + 2.7);
  e.osc("sine", 5.5, t, 2.8, e.gain(9, o.frequency)); // vibrato
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.4 * g, t + 0.5);
  gg.gain.linearRampToValueAtTime(0.3 * g, t + 2.0);
  gg.gain.linearRampToValueAtTime(0.0001, t + 2.8);
});

def("hiss", 2, 3.2, (e, t, out, g) => {
  // löyly: water on the sauna stove
  const gg = e.gain(0, out);
  const hp = e.filter("highpass", 2200, 0.7, gg);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.5 * g, t + 0.05);
  gg.gain.exponentialRampToValueAtTime(0.12 * g, t + 0.8);
  gg.gain.exponentialRampToValueAtTime(0.0001, t + 3);
  e.noise(t, 3, hp);
  burst(e, t, out, "bandpass", 5000, 2, 0.15 * g, 0.01, 0.6);
});

def("splash", 3, 1.5, (e, t, out, g) => {
  burst(e, t, out, "lowpass", 1800, 0.7, 0.8 * g, 0.005, 0.6, true);
  burst(e, t + 0.02, out, "bandpass", 3000, 1, 0.35 * g, 0.005, 0.5);
  tone(e, t + 0.3, out, "sine", 500, 0.12 * g, 0.01, 0.2, 900);
});

def("fireCrackle", 2, 0.3, (e, t, out, g) => {
  burst(e, t, out, "highpass", 2500, 0.7, 0.4 * g, 0.001, 0.02);
  burst(e, t + 0.03, out, "bandpass", 1500, 2, 0.25 * g, 0.001, 0.04);
});

// ---------------------------------------------------------------- people

def("laugh", 1, 1.0, (e, t, out, g, p) => {
  const f = rnd(190, 280) * p;
  voice(e, t, out, f, f * 0.8, 780, 1250, 0.45 * g, 0.9, 5, 6.5);
});

def("kippis", 12, 1.0, (e, t, out, g, p) => {
  // "kip-pis!" by three slightly different voices
  for (let k = 0; k < 3; k++) {
    const s = t + rnd(0, 0.06);
    const f = rnd(140, 260) * p;
    burst(e, s, out, "bandpass", 2500, 2, 0.2 * g, 0.001, 0.02); // k
    voice(e, s + 0.03, out, f * 1.15, f * 1.1, 320, 2300, 0.45 * g, 0.12); // i
    voice(e, s + 0.23, out, f * 1.3, f * 1.05, 320, 2400, 0.5 * g, 0.18); // pi
    burst(e, s + 0.4, out, "highpass", 5000, 0.7, 0.18 * g, 0.01, 0.15); // s
  }
});

def("cheer", 4, 1.6, (e, t, out, g) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 900, 0.8, gg);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.35 * g, t + 0.25);
  gg.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
  e.noise(t, 1.5, bp);
  for (let k = 0; k < 3; k++) voice(e, t + rnd(0, 0.15), out, rnd(180, 320), rnd(220, 380), 700, 1150, 0.18 * g, 1.1);
});

def("snore", 2, 2.6, (e, t, out, g) => {
  const gg = e.gain(0, out);
  const lp = e.filter("lowpass", 500, 3, gg);
  e.osc("sawtooth", 38, t, 1.2, lp);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.4 * g, t + 0.6);
  gg.gain.linearRampToValueAtTime(0.0001, t + 1.2);
  burst(e, t + 1.4, out, "bandpass", 1200, 1, 0.08 * g, 0.3, 0.8);
});

// ---------------------------------------------------------------- impacts / world events

def("punch", 2, 0.4, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 140 * p, 0.8 * g, 0.002, 0.16, 50);
  burst(e, t, out, "lowpass", 2400, 0.7, 0.6 * g, 0.001, 0.07);
});

def("thump", 2, 0.4, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 80 * p, 0.7 * g, 0.003, 0.2, 40);
  burst(e, t, out, "lowpass", 500, 0.7, 0.5 * g, 0.003, 0.2, true);
});

// (crash agent) car crashes: v = severity 0 light .. 2 heavy
def("crunch", 7, 1.2, (e, t, out, g, p, v) => {
  const k = 1 + v * 0.5;
  tone(e, t, out, "sine", 70 * p, 0.9 * g, 0.002, 0.25 * k, 32); // body thud
  burst(e, t, out, "lowpass", 380, 0.7, 0.8 * g, 0.002, 0.35 * k, true);
  // tearing sheet metal: a few ragged band-passed noise grains
  for (let i = 0; i < 3 + v; i++) burst(e, t + 0.015 + i * rnd(0.03, 0.07), out, "bandpass", rnd(700, 2200) * p, rnd(3, 7), 0.28 * g, 0.004, rnd(0.06, 0.16));
  tone(e, t + 0.02, out, "sawtooth", rnd(160, 240) * p, 0.05 * g, 0.01, 0.3 * k, 90); // groaning panel
});
def("shatter", 7, 1.4, (e, t, out, g, p) => {
  burst(e, t, out, "highpass", 4200, 0.7, 0.45 * g, 0.001, 0.12); // the break
  for (let i = 0; i < 5; i++) {
    const d = 0.04 + i * rnd(0.05, 0.12); // bits tinkling onto the road
    tone(e, t + d, out, "sine", rnd(3800, 6800) * p, 0.07 * g, 0.001, rnd(0.05, 0.14));
  }
  burst(e, t + 0.05, out, "bandpass", 6500, 2, 0.18 * g, 0.01, 0.5);
});
def("airbag", 2, 0.6, (e, t, out, g) => {
  burst(e, t, out, "lowpass", 1800, 0.7, 0.9 * g, 0.001, 0.09); // pop
  burst(e, t + 0.03, out, "bandpass", 900, 0.8, 0.25 * g, 0.02, 0.45, true); // hiss of the bag
});

def("door", 4, 0.9, (e, t, out, g, p, v) => {
  burst(e, t, out, "bandpass", 2600, 3, 0.25 * g, 0.001, 0.03); // latch
  tone(e, t + 0.35, out, "sine", 85 * p, 0.6 * g, 0.003, 0.2, 50); // door closes
  burst(e, t + 0.35, out, "lowpass", 600, 0.7, 0.4 * g, 0.003, 0.15, true);
  if (v === 1) tone(e, t + 0.02, out, "sine", 2093, 0.15 * g, 0.002, 0.7); // shop bell
});

def("horn", 2, 0.6, (e, t, out, g, p, v) => {
  const gg = e.gain(0, out);
  const lp = e.filter("lowpass", 2200, 1, gg);
  const dur = v === 1 ? 0.15 : 0.45;
  for (const f of v === 2 ? [180, 226] : [392, 494]) e.osc("square", f * p, t, dur, lp);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.16 * g, t + 0.015);
  gg.gain.setValueAtTime(0.16 * g, t + dur - 0.02);
  gg.gain.linearRampToValueAtTime(0.0001, t + dur);
});

def("engine", 2, 1.4, (e, t, out, g, p) => {
  // starter + rev
  const gg = e.gain(0, out);
  const lp = e.filter("lowpass", 700, 1.5, gg);
  const o = e.osc("sawtooth", 35 * p, t, 1.3, lp);
  o.frequency.setValueAtTime(18 * p, t);
  o.frequency.linearRampToValueAtTime(22 * p, t + 0.35);
  o.frequency.exponentialRampToValueAtTime(95 * p, t + 0.7);
  o.frequency.exponentialRampToValueAtTime(45 * p, t + 1.3);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.35 * g, t + 0.4);
  gg.gain.linearRampToValueAtTime(0.25 * g, t + 1.0);
  gg.gain.linearRampToValueAtTime(0.0001, t + 1.35);
  burst(e, t, out, "bandpass", 2000, 4, 0.1 * g, 0.01, 0.3);
});

def("brake", 2, 0.8, (e, t, out, g) => {
  burst(e, t, out, "bandpass", 2600, 5, 0.25 * g, 0.02, 0.6);
  tone(e, t, out, "sawtooth", 1900, 0.025 * g, 0.03, 0.6, 1500);
});

def("steal", 4, 0.8, (e, t, out, g) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 600, 2, gg);
  bp.frequency.exponentialRampToValueAtTime(4000, t + 0.18);
  e.env(gg.gain, t, 0.25 * g, 0.03, 0.18);
  e.noise(t, 0.22, bp);
  [659, 523, 392].forEach((f, i) => tone(e, t + 0.2 + i * 0.12, out, "triangle", f, 0.2 * g, 0.004, 0.14));
});

// ---------------------------------------------------------------- bar / money

def("cash", 5, 1.3, (e, t, out, g) => {
  burst(e, t, out, "bandpass", 1800, 2, 0.15 * g, 0.01, 0.12); // drawer
  tone(e, t + 0.05, out, "square", 180, 0.06 * g, 0.002, 0.06); // ka-
  for (const [f, a] of [[2637, 0.18], [3520, 0.12], [5274, 0.06]] as const) tone(e, t + 0.16, out, "sine", f, a * g, 0.002, 1.0); // -ching
});

def("glass", 4, 0.8, (e, t, out, g, p) => {
  for (const d of [0, rnd(0.06, 0.1)]) {
    tone(e, t + d, out, "sine", rnd(3000, 3400) * p, 0.12 * g, 0.001, 0.35);
    tone(e, t + d, out, "sine", rnd(4600, 5200) * p, 0.06 * g, 0.001, 0.2);
  }
});

def("gulp", 2, 0.6, (e, t, out, g) => {
  for (const d of [0, 0.25]) tone(e, t + d, out, "sine", 320, 0.3 * g, 0.01, 0.12, 140);
});

// ---------------------------------------------------------------- UI

def("click", 1, 0.06, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 1800 * p, 0.12 * g, 0.001, 0.03);
});

def("open", 2, 0.15, (e, t, out, g) => {
  tone(e, t, out, "triangle", 880, 0.1 * g, 0.002, 0.05);
  tone(e, t + 0.05, out, "triangle", 1320, 0.1 * g, 0.002, 0.07);
});

def("close", 2, 0.15, (e, t, out, g) => {
  tone(e, t, out, "triangle", 1320, 0.09 * g, 0.002, 0.05);
  tone(e, t + 0.05, out, "triangle", 880, 0.09 * g, 0.002, 0.07);
});

// v: 0 info, 1 good, 2 bad, 3 drunk
def("toast", 2, 0.5, (e, t, out, g, _p, v) => {
  if (v === 1) {
    tone(e, t, out, "triangle", 784, 0.1 * g, 0.003, 0.12);
    tone(e, t + 0.07, out, "triangle", 1175, 0.1 * g, 0.003, 0.2);
  } else if (v === 2) {
    tone(e, t, out, "triangle", 330, 0.14 * g, 0.003, 0.12);
    tone(e, t + 0.1, out, "triangle", 247, 0.14 * g, 0.003, 0.2);
  } else if (v === 3) {
    const o = tone(e, t, out, "triangle", 700, 0.12 * g, 0.01, 0.4, 350);
    e.osc("sine", 9, t, 0.4, e.gain(40, o.frequency));
  } else tone(e, t, out, "sine", 1046, 0.07 * g, 0.002, 0.12);
});

def("beep", 2, 0.3, (e, t, out, g, _p, v) => {
  if (v === 1) {
    tone(e, t, out, "square", 220, 0.05 * g, 0.002, 0.25);
    return;
  }
  tone(e, t, out, "sine", 1760, 0.12 * g, 0.002, 0.07);
  tone(e, t + 0.1, out, "sine", 2349, 0.12 * g, 0.002, 0.1);
});

def("jingle", 6, 1.2, (e, t, out, g) => {
  [523, 659, 784, 1047].forEach((f, i) => tone(e, t + i * 0.09, out, "triangle", f, 0.13 * g, 0.004, i === 3 ? 0.6 : 0.15));
  tone(e, t + 0.36, out, "sine", 2093, 0.05 * g, 0.004, 0.7);
  tone(e, t + 0.42, out, "sine", 3136, 0.03 * g, 0.004, 0.6);
});

def("heartbeat", 2, 0.5, (e, t, out, g) => {
  tone(e, t, out, "sine", 58, 0.9 * g, 0.008, 0.1, 40);
  tone(e, t + 0.24, out, "sine", 50, 0.6 * g, 0.008, 0.1, 36);
});

// (guns, src/player/guns.ts) v = 0 rifle (sharp crack + boom), 1 shotgun (wider, duller boom), 2 flare pistol (pop + hiss),
// 3 = the echo rolling back off the fell (soft, low-passed, long)
def("gunshot", 6, 2.2, (e, t, out, g, p, v) => {
  if (v === 2) {
    burst(e, t, out, "lowpass", 1600 * p, 0.7, 0.55 * g, 0.001, 0.08);
    tone(e, t, out, "sine", 110 * p, 0.4 * g, 0.002, 0.12, 50);
    burst(e, t + 0.04, out, "bandpass", 3000, 1.2, 0.12 * g, 0.05, 1.4); // the flare burning off
    return;
  }
  if (v === 3) {
    burst(e, t, out, "lowpass", 420 * p, 0.7, 0.32 * g, 0.03, 1.1, true);
    burst(e, t + 0.25, out, "lowpass", 300 * p, 0.7, 0.18 * g, 0.05, 1.2, true);
    return;
  }
  const sg = v === 1 ? 0.9 : 1;
  burst(e, t, out, "highpass", v === 1 ? 1400 : 2600, 0.7, 1.0 * g * sg, 0.0005, v === 1 ? 0.05 : 0.025); // the crack
  tone(e, t, out, "sine", (v === 1 ? 70 : 95) * p, 1.0 * g, 0.001, v === 1 ? 0.35 : 0.22, 32); // the thump in your chest
  burst(e, t, out, "lowpass", (v === 1 ? 700 : 1100) * p, 0.7, 0.95 * g, 0.001, v === 1 ? 0.6 : 0.42, true); // the boom
  burst(e, t + 0.012, out, "bandpass", 1800 * p, 0.9, 0.35 * g, 0.002, 0.18);
});
// (guns) working the bolt (v 0) / racking the pump (v 1) / an empty click (v 2)
def("gunAction", 3, 0.5, (e, t, out, g, p, v) => {
  if (v === 2) {
    burst(e, t, out, "bandpass", 3800 * p, 4, 0.3 * g, 0.001, 0.025);
    return;
  }
  const d = v === 1 ? 0.13 : 0.2;
  burst(e, t, out, "bandpass", (v === 1 ? 1700 : 2600) * p, 3, 0.3 * g, 0.002, 0.04); // back
  burst(e, t + d, out, "bandpass", (v === 1 ? 1400 : 2200) * p, 3, 0.35 * g, 0.002, 0.05); // forward
  tone(e, t + d, out, "square", 240 * p, 0.04 * g, 0.001, 0.03);
});
