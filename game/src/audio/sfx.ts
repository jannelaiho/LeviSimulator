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
  /** (audio polish) mover speed in m/s (footsteps: a slow step crunches longer, a running one is sharper) */
  speed?: number;
}

type Fn = (e: Engine, t: number, out: AudioNode, g: number, p: number, v: number, o: SfxOpts) => void;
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
  r.fn(e, t, out, o.gain ?? 1, o.pitch ?? 1, o.variant ?? 0, o);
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
function voice(
  e: Engine,
  t: number,
  out: AudioNode,
  f0: number,
  f0end: number,
  F1: number,
  F2: number,
  peak: number,
  dur: number,
  pulses = 0,
  pulseRate = 6,
): void {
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
// (audio polish) o.speed: a slow step rolls heel-to-toe over ~120 ms and crunches longer; a running step is a
// shorter, harder crunch. Each grain is a tiny band-passed noise burst (snow crystals collapsing).
def("step", 8, 0.35, (e, t, out, g, p, v, o) => {
  const run = Math.min(1, Math.max(0, ((o.speed ?? 1.6) - 1.5) / 4)); // 0 = stroll, 1 = sprint
  if (v === 4) {
    // (banks) boot punching into a packed plough bank: a dull whump, then the crust and grains compacting
    burst(e, t, out, "lowpass", rnd(320, 480) * p, 0.8, 0.42 * g, 0.012, 0.16, true);
    for (let i = 0; i < 4; i++)
      burst(e, t + 0.03 + i * rnd(0.018, 0.04), out, "bandpass", rnd(900, 2400) * p, 1.4, 0.12 * g * (1 - i * 0.18), 0.003, rnd(0.03, 0.07));
    tone(e, t + 0.05, out, "triangle", rnd(900, 1300) * p, 0.02 * g, 0.01, 0.05, rnd(700, 1000) * p);
    return;
  }
  if (v === 2) {
    // wooden floor: heel, then toe, with a little boom from the boards
    const toe = 0.09 - 0.04 * run;
    tone(e, t, out, "sine", rnd(95, 125) * p, 0.32 * g, 0.003, 0.08, 60);
    burst(e, t, out, "lowpass", 1500, 0.7, 0.1 * g, 0.002, 0.035);
    tone(e, t + toe, out, "sine", rnd(140, 170) * p, 0.14 * g, 0.003, 0.05, 90);
    burst(e, t + toe, out, "bandpass", rnd(1800, 2600), 1.2, 0.05 * g, 0.002, 0.025);
    if (Math.random() < 0.08) tone(e, t + 0.02, out, "sawtooth", rnd(260, 340), 0.012 * g, 0.03, 0.15, rnd(220, 300)); // a board creaks
    return;
  }
  if (v === 1) {
    // deep soft snow: a muffled whump as the boot sinks, then loose snow settling
    const sink = 0.2 - 0.07 * run;
    burst(e, t, out, "lowpass", rnd(420, 650) * p, 0.8, 0.3 * g, 0.025, sink, true);
    burst(e, t + 0.02, out, "bandpass", rnd(800, 1200) * p, 1.1, 0.07 * g, 0.03, sink * 0.7);
    for (let i = 0; i < 3; i++) burst(e, t + 0.06 + i * rnd(0.03, 0.06), out, "bandpass", rnd(1200, 2600) * p, 1.6, 0.035 * g, 0.004, rnd(0.03, 0.06));
    return;
  }
  // cold packed snow (road 0, piste 3): a heel-to-toe roll of crunchy grains, plus the famous squeak on the road
  const roll = 0.13 - 0.07 * run;
  const n = 5;
  const lo = v === 3 ? 1100 : 1500,
    hi = v === 3 ? 3000 : 4400;
  burst(e, t, out, "lowpass", 380 * p, 0.7, (0.08 + 0.08 * run) * g, 0.003, 0.05, true); // heel
  for (let i = 0; i < n; i++) {
    const at = t + 0.008 + (roll * i) / n + rnd(0, 0.012);
    burst(e, at, out, "bandpass", rnd(lo, hi) * p, 1.5, (v === 3 ? 0.11 : 0.15) * g * (1 - 0.1 * i) * (0.8 + 0.4 * run), 0.002, rnd(0.015, 0.04));
  }
  if (v === 0) tone(e, t + roll * 0.4, out, "triangle", rnd(1300, 2000) * p, 0.03 * g * (1 - 0.5 * run), 0.012, 0.05 + 0.03 * (1 - run), rnd(1600, 2400) * p);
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

// (fight2) a short effort / pain grunt (src/combat/sfx.ts); v 0 = effort ("hnh!"), 1 = hit ("oof")
def("grunt", 3, 0.35, (e, t, out, g, p, v) => {
  const f = rnd(115, 165) * p;
  voice(e, t, out, f * (v ? 1.15 : 1), f * (v ? 0.7 : 0.9), v ? 560 : 700, v ? 950 : 1150, 0.42 * g, v ? 0.26 : 0.15);
  burst(e, t, out, "bandpass", 900, 1.5, 0.08 * g, 0.002, 0.06);
});
// (fight2) a block: forearm on forearm through thick jacket sleeves
def("block", 2, 0.25, (e, t, out, g, p) => {
  burst(e, t, out, "bandpass", 700 * p, 1.2, 0.5 * g, 0.001, 0.07, true);
  tone(e, t, out, "sine", 110 * p, 0.35 * g, 0.002, 0.08, 70);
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

// (audio polish) door: the handle and latch, a breath of air as it swings, sometimes a hinge, the heavy
// close against the frame (a low boom through the wall) and the latch catching. v 1 adds a shop bell.
def("door", 9, 1.0, (e, t, out, g, p, v) => {
  burst(e, t, out, "bandpass", 2300 * p, 4, 0.18 * g, 0.001, 0.025); // handle
  tone(e, t + 0.012, out, "triangle", 1650 * p, 0.03 * g, 0.001, 0.05);
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 350, 0.8, gg);
  bp.frequency.linearRampToValueAtTime(900, t + 0.3);
  gg.gain.setValueAtTime(0.0001, t + 0.05);
  gg.gain.linearRampToValueAtTime(0.06 * g, t + 0.18);
  gg.gain.linearRampToValueAtTime(0.0001, t + 0.38);
  e.noise(t + 0.05, 0.35, bp, true); // air / weatherstrip
  if (Math.random() < 0.4) {
    const cg = e.gain(0, out);
    const cb = e.filter("bandpass", rnd(800, 1200), 7, cg);
    e.osc("sawtooth", rnd(18, 26), t + 0.08, 0.3, cb);
    cg.gain.setValueAtTime(0.0001, t + 0.08);
    cg.gain.linearRampToValueAtTime(0.05 * g, t + 0.18);
    cg.gain.linearRampToValueAtTime(0.0001, t + 0.38);
  }
  tone(e, t + 0.42, out, "sine", 72 * p, 0.55 * g, 0.004, 0.22, 45); // the door meets the frame
  burst(e, t + 0.42, out, "lowpass", 480, 0.7, 0.32 * g, 0.003, 0.16, true);
  burst(e, t + 0.445, out, "bandpass", 2700 * p, 4, 0.16 * g, 0.001, 0.03); // latch catches
  if (v === 1) {
    tone(e, t + 0.02, out, "sine", 2093, 0.11 * g, 0.002, 0.8);
    tone(e, t + 0.02, out, "sine", 2093 * 2.76, 0.035 * g, 0.002, 0.3);
  }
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
  for (const [f, a] of [
    [2637, 0.18],
    [3520, 0.12],
    [5274, 0.06],
  ] as const)
    tone(e, t + 0.16, out, "sine", f, a * g, 0.002, 1.0); // -ching
});

// (audio polish) two glasses touching: inharmonic glass partials (1 : 2.32 : 4.25) with fast upper decays,
// each glass its own pitch. v 1 = cups / porcelain (lower, duller).
def("glass", 8, 0.8, (e, t, out, g, p, v) => {
  for (const d of [0, rnd(0.004, 0.012)]) {
    const f0 = (v === 1 ? rnd(1300, 1900) : rnd(2100, 3300)) * p;
    const k = d ? 0.7 : 1;
    tone(e, t + d, out, "sine", f0, 0.1 * g * k, 0.001, v === 1 ? 0.12 : 0.32);
    tone(e, t + d, out, "sine", f0 * 2.32, 0.05 * g * k, 0.001, v === 1 ? 0.06 : 0.16);
    tone(e, t + d, out, "sine", f0 * 4.25, 0.025 * g * k, 0.001, 0.07);
    burst(e, t + d, out, "highpass", 5000, 0.7, 0.05 * g * k, 0.0005, 0.006);
  }
});

// (audio polish) a fork / knife on a plate
def("cutlery", 5, 0.5, (e, t, out, g, p) => {
  const hits = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < hits; i++) burst(e, t + i * rnd(0.05, 0.13), out, "bandpass", rnd(3800, 6200) * p, 9, 0.12 * g, 0.0005, rnd(0.02, 0.05));
  tone(e, t, out, "sine", rnd(1100, 1500) * p, 0.02 * g, 0.001, 0.25);
});

// (audio polish) a room clapping: dense, slightly random hand claps (one noise source, fast gain flutter)
def("applause", 2, 3.4, (e, t, out, g) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 1700, 0.7, gg);
  const len = 2.6 + Math.random() * 0.6;
  gg.gain.setValueAtTime(0.0001, t);
  for (let s = 0.01; s < len; s += 0.011 + Math.random() * 0.012) {
    const env = Math.min(1, s / 0.25) * (s > len - 1 ? Math.max(0, (len - s) / 1) : 1);
    gg.gain.setValueAtTime((0.05 + 0.25 * Math.random()) * env * g, t + s);
  }
  gg.gain.setValueAtTime(0.0001, t + len);
  e.noise(t, len, bp);
  burst(e, t, out, "lowpass", 600, 0.7, 0.05 * g, 0.4, len * 0.6, true); // the room
});

// (audio polish) interiors: toilet flush, reception desk bell, knocking on a cubicle door, a lift ding,
// the DJ's record scratch
def("flush", 3, 3.0, (e, t, out, g) => {
  burst(e, t, out, "bandpass", 3000, 2, 0.12 * g, 0.002, 0.04); // lever
  const gg = e.gain(0, out);
  const lp = e.filter("lowpass", 1400, 0.8, gg);
  lp.frequency.linearRampToValueAtTime(500, t + 2.6);
  gg.gain.setValueAtTime(0.0001, t + 0.05);
  gg.gain.linearRampToValueAtTime(0.4 * g, t + 0.35);
  gg.gain.linearRampToValueAtTime(0.0001, t + 2.8);
  e.noise(t + 0.05, 2.8, lp, true);
  tone(e, t + 1.6, out, "sine", 260, 0.05 * g, 0.05, 0.6, 520); // gurgle
});
def("deskBell", 3, 1.8, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 2380 * p, 0.2 * g, 0.001, 1.6);
  tone(e, t, out, "sine", 2380 * 2.71 * p, 0.06 * g, 0.001, 0.5);
  burst(e, t, out, "highpass", 4000, 0.7, 0.08 * g, 0.0005, 0.01);
});
def("knock", 6, 0.6, (e, t, out, g) => {
  for (let i = 0; i < 3; i++) {
    tone(e, t + i * 0.17, out, "sine", rnd(170, 200), 0.4 * g, 0.002, 0.07, 120);
    burst(e, t + i * 0.17, out, "bandpass", 900, 1.2, 0.2 * g, 0.001, 0.04, true);
  }
});
def("ding", 2, 1.4, (e, t, out, g) => {
  tone(e, t, out, "sine", 1320, 0.12 * g, 0.002, 1.2);
  tone(e, t, out, "sine", 2640 * 1.01, 0.03 * g, 0.002, 0.5);
});
def("scratch", 2, 0.6, (e, t, out, g) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 700, 3, gg);
  bp.frequency.setValueAtTime(700, t);
  bp.frequency.exponentialRampToValueAtTime(2400, t + 0.12);
  bp.frequency.exponentialRampToValueAtTime(500, t + 0.3);
  bp.frequency.exponentialRampToValueAtTime(1800, t + 0.45);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.35 * g, t + 0.03);
  gg.gain.linearRampToValueAtTime(0.0001, t + 0.5);
  e.noise(t, 0.5, bp);
});

def("gulp", 2, 0.6, (e, t, out, g) => {
  for (const d of [0, 0.25]) tone(e, t + d, out, "sine", 320, 0.3 * g, 0.01, 0.12, 140);
});

// (audio polish) a snowmobile far away across the fell: a thin two-stroke drone that swells and fades
def("sledDistant", 3, 10, (e, t, out, g, p) => {
  const len = rnd(6, 9);
  const gg = e.gain(0, out);
  const lp = e.filter("lowpass", 650, 0.9, gg);
  const o = e.osc("sawtooth", rnd(95, 120) * p, t, len, lp);
  o.frequency.linearRampToValueAtTime(rnd(120, 150) * p, t + len * 0.4);
  o.frequency.linearRampToValueAtTime(rnd(90, 110) * p, t + len);
  e.osc("sine", rnd(5, 9), t, len, e.gain(4, o.frequency)); // throttle wobble
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.18 * g, t + len * 0.45);
  gg.gain.linearRampToValueAtTime(0.0001, t + len);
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

// (conga) src/player/conga.ts: a soft low drum on the kicks, a crowd "HEY!" on a kick right on the beat
def("congaDrum", 2, 0.35, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 140 * p, 0.28 * g, 0.004, 0.22, 70 * p);
  burst(e, t, out, "bandpass", 900 * p, 1.2, 0.05 * g, 0.002, 0.05);
});
def("congaHey", 7, 0.6, (e, t, out, g, p) => {
  for (let k = 0; k < 3; k++) {
    const s = t + rnd(0, 0.05);
    const f = rnd(170, 290) * p;
    burst(e, s, out, "highpass", 1800, 0.8, 0.08 * g, 0.004, 0.05); // h
    voice(e, s + 0.03, out, f * 1.2, f * 0.95, 560, 1900, 0.32 * g, 0.24); // ey
  }
});

// ---------------------------------------------------------------- (forest) woodland life: src/npc/forestLife.ts
// Short, subtle recipes. v picks a variant where noted.

// wing whirr: v 0 = willow ptarmigan flock bursting up (fast fluttery whirr), v 1 = capercaillie (heavy clatter), v 2 = a small bird flitting
def("wingWhirr", 3, 1.2, (e, t, out, g, p, v) => {
  const n = v === 1 ? 7 : v === 2 ? 3 : 14;
  const rate = v === 1 ? 9 : v === 2 ? 18 : 26;
  const f = (v === 1 ? 700 : v === 2 ? 2600 : 1700) * p;
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", f, v === 1 ? 0.9 : 1.4, gg);
  gg.gain.setValueAtTime(0.0001, t);
  for (let i = 0; i < n; i++) {
    const s = t + i / rate;
    const k = (1 - i / n) * (v === 1 ? 0.6 : v === 2 ? 0.25 : 0.4) * g;
    gg.gain.linearRampToValueAtTime(k, s + 0.008);
    gg.gain.linearRampToValueAtTime(k * 0.15, s + 0.6 / rate);
  }
  gg.gain.linearRampToValueAtTime(0.0001, t + n / rate + 0.05);
  e.noise(t, n / rate + 0.1, bp);
});

// red fox: v 0 = a sharp double "wow-wow" bark, v 1 = the eerie night scream
def("foxBark", 2, 1.4, (e, t, out, g, p, v) => {
  if (v === 1) {
    voice(e, t, out, 900 * p, 520 * p, 1300, 2600, 0.32 * g, 1.1);
    return;
  }
  for (let i = 0; i < 2; i++) voice(e, t + i * 0.32, out, 620 * p, 380 * p, 900, 1900, 0.35 * g, 0.16);
});

// red squirrel chatter: a fast dry rattle
def("squirrelChatter", 1, 1.0, (e, t, out, g, p) => {
  const n = 10 + Math.floor(Math.random() * 6);
  for (let i = 0; i < n; i++) burst(e, t + i * 0.055, out, "bandpass", rnd(3200, 4200) * p, 5, 0.14 * g, 0.002, 0.03);
});

// Siberian jay (kuukkeli): a soft mewing "kuuk" / a harsh scold when mobbing
def("jayCall", 2, 0.7, (e, t, out, g, p, v) => {
  if (v === 1) {
    for (let i = 0; i < 4; i++) burst(e, t + i * 0.11, out, "bandpass", 2300 * p, 2.5, 0.16 * g, 0.004, 0.07);
    return;
  }
  tone(e, t, out, "triangle", 1250 * p, 0.12 * g, 0.03, 0.35, 900 * p);
});

// dog bark (Finnish spitz: high, rapid, insistent): v = number of barks - 1
def("dogBark", 4, 1.4, (e, t, out, g, p, v) => {
  const n = 1 + Math.min(4, v);
  for (let i = 0; i < n; i++) {
    const s = t + i * rnd(0.2, 0.28);
    burst(e, s, out, "bandpass", 1100 * p, 1.2, 0.2 * g, 0.004, 0.06);
    voice(e, s, out, 560 * p, 380 * p, 800, 1700, 0.4 * g, 0.12);
  }
});

// a rifle shot far away (hunters over the fell): soft thud and a long rolling echo
def("shotEcho", 3, 3.0, (e, t, out, g, p) => {
  burst(e, t, out, "lowpass", 900 * p, 0.7, 0.35 * g, 0.002, 0.25, true);
  burst(e, t + 0.4, out, "lowpass", 500 * p, 0.7, 0.16 * g, 0.08, 1.2, true);
  burst(e, t + 1.1, out, "lowpass", 380 * p, 0.7, 0.09 * g, 0.15, 1.5, true);
});

// owl hoot (Ural owl: a deep "whoo… whoo-hoo")
def("owlHoot", 3, 1.8, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 340 * p, 0.25 * g, 0.06, 0.4, 300 * p);
  tone(e, t + 0.75, out, "sine", 330 * p, 0.2 * g, 0.05, 0.25, 310 * p);
  tone(e, t + 1.1, out, "sine", 320 * p, 0.22 * g, 0.05, 0.45, 280 * p);
});

// (throw) a wooden chair hitting the floor: a hollow knock, then a leg or two clattering after it
def("woodKnock", 6, 0.6, (e, t, out, g, p) => {
  tone(e, t, out, "triangle", rnd(190, 240) * p, 0.35 * g, 0.001, 0.09, 120 * p);
  burst(e, t, out, "bandpass", rnd(700, 950) * p, 2.5, 0.4 * g, 0.001, 0.07);
  for (let i = 1; i < 3; i++) {
    const s = t + i * rnd(0.05, 0.11);
    burst(e, s, out, "bandpass", rnd(900, 1500) * p, 3, (0.2 / i) * g, 0.001, 0.04);
    tone(e, s, out, "triangle", rnd(260, 380) * p, (0.12 / i) * g, 0.001, 0.05);
  }
});

// (throw) an empty can: a thin aluminium tonk and a little rattle
def("canClank", 4, 0.4, (e, t, out, g, p) => {
  tone(e, t, out, "sine", rnd(1900, 2500) * p, 0.12 * g, 0.001, 0.12);
  tone(e, t, out, "sine", rnd(3400, 4200) * p, 0.05 * g, 0.001, 0.08);
  burst(e, t, out, "bandpass", 3500 * p, 3, 0.18 * g, 0.001, 0.03);
  burst(e, t + rnd(0.06, 0.1), out, "bandpass", 4200 * p, 4, 0.06 * g, 0.001, 0.025);
});

// (season) other modules may add their own procedural one-shots (season/fireworksAudio.ts) with the same building blocks
export const defSfx = def;
export { burst as sfxBurst, tone as sfxTone };
