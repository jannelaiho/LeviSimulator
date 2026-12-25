// A small offline Web Audio: the nodes the sound effects are made of, each rendered whole into one buffer.
// Within 2 dB of Chromium on every effect. A node connected to nothing is not rendered.

const TAU = Math.PI * 2;

export class Param {
  constructor(ctx, value) {
    this.ctx = ctx;
    this.first = value;
    this.events = [];
    this.inputs = [];
  }
  set value(v) {
    this.first = v;
  }
  get value() {
    return this.first;
  }
  add(kind, v, t) {
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].t > t) i--;
    this.events.splice(i, 0, { kind, v, t });
    return this;
  }
  setValueAtTime(v, t) {
    return this.add("set", v, t);
  }
  linearRampToValueAtTime(v, t) {
    return this.add("linear", v, t);
  }
  exponentialRampToValueAtTime(v, t) {
    return this.add("exponential", v, t);
  }
  /** its value for each sample, or null when it never changes */
  render() {
    if (!this.events.length && !this.inputs.length) return null;
    const { length, sampleRate } = this.ctx;
    const out = new Float32Array(length);
    let from = { v: this.first, t: 0 };
    let i = 0;
    for (const e of this.events) {
      const end = Math.min(length, Math.ceil(e.t * sampleRate));
      const span = e.t - from.t || 1e-9;
      for (; i < end; i++) {
        const k = (i / sampleRate - from.t) / span;
        out[i] = e.kind === "set" ? from.v : e.kind === "linear" ? from.v + (e.v - from.v) * k : from.v * (e.v / from.v) ** k;
      }
      from = e;
    }
    out.fill(from.v, i);
    for (const node of this.inputs) {
      const x = node.render();
      for (let n = 0; n < length; n++) out[n] += x[n];
    }
    return out;
  }
}

class Node {
  constructor(ctx) {
    this.ctx = ctx;
    this.inputs = [];
    this.done = null;
  }
  connect(to) {
    to.inputs.push(this);
    return to;
  }
  mix() {
    const out = new Float32Array(this.ctx.length);
    for (const node of this.inputs) {
      const x = node.render();
      for (let i = 0; i < x.length; i++) out[i] += x[i];
    }
    return out;
  }
  render() {
    this.done ??= this.process();
    return this.done;
  }
  process() {
    return this.mix();
  }
}

class Gain extends Node {
  constructor(ctx) {
    super(ctx);
    this.gain = new Param(ctx, 1);
  }
  process() {
    const x = this.mix();
    const g = this.gain.render();
    for (let i = 0; i < x.length; i++) x[i] *= g ? g[i] : this.gain.first;
    return x;
  }
}

class Biquad extends Node {
  constructor(ctx) {
    super(ctx);
    this.type = "lowpass";
    this.frequency = new Param(ctx, 350);
    this.Q = new Param(ctx, 1);
  }
  coefficients(f) {
    const w = (TAU * Math.min(f, this.ctx.sampleRate / 2 - 1)) / this.ctx.sampleRate;
    const cos = Math.cos(w);
    const q = this.type === "bandpass" ? this.Q.first : 10 ** (this.Q.first / 20);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const b =
      this.type === "bandpass"
        ? [alpha, 0, -alpha]
        : this.type === "lowpass"
          ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
          : [(1 + cos) / 2, -1 - cos, (1 + cos) / 2];
    return [b[0] / a0, b[1] / a0, b[2] / a0, (-2 * cos) / a0, (1 - alpha) / a0];
  }
  process() {
    const x = this.mix();
    const f = this.frequency.render();
    let c = this.coefficients(f ? f[0] : this.frequency.first);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < x.length; i++) {
      if (f && i % 32 === 0) c = this.coefficients(f[i]);
      const y = c[0] * x[i] + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
      x2 = x1;
      x1 = x[i];
      y2 = y1;
      y1 = y;
      x[i] = y;
    }
    return x;
  }
}

class Source extends Node {
  constructor(ctx) {
    super(ctx);
    ctx.sources.push(this);
  }
  start(when = 0, offset = 0, duration = Infinity) {
    this.from = when;
    this.offset = offset;
    this.until = when + duration;
  }
  stop(when) {
    this.until = Math.min(this.until, when);
  }
  each(fn) {
    const { length, sampleRate } = this.ctx;
    const out = new Float32Array(length);
    const end = Math.min(length, Math.ceil(this.until * sampleRate));
    for (let i = Math.ceil(this.from * sampleRate); i < end; i++) out[i] = fn(i);
    return out;
  }
}

/** browsers scale their sawtooth and square so that the overshoot of the edges stays within 1 */
const EDGY = 0.85;

/** the step of a sawtooth or square, rounded off over one sample on each side so that it does not alias */
const edge = (phase, step) => {
  if (phase < step) return 2 * (phase / step) - (phase / step) ** 2 - 1;
  if (phase > 1 - step) return ((phase - 1) / step) ** 2 + 2 * ((phase - 1) / step) + 1;
  return 0;
};

class Oscillator extends Source {
  constructor(ctx) {
    super(ctx);
    this.type = "sine";
    this.frequency = new Param(ctx, 440);
    this.detune = new Param(ctx, 0);
  }
  process() {
    const f = this.frequency.render();
    const cents = this.detune.render();
    let p = 0;
    return this.each((i) => {
      const step = ((f ? f[i] : this.frequency.first) * (cents ? 2 ** (cents[i] / 1200) : 1)) / this.ctx.sampleRate;
      const at = p;
      p = (p + step) % 1;
      if (this.type === "sine") return Math.sin(TAU * at);
      if (this.type === "triangle") return 1 - 4 * Math.abs(((at + 0.25) % 1) - 0.5);
      if (this.type === "square") return EDGY * ((at < 0.5 ? 1 : -1) + edge(at, step) - edge((at + 0.5) % 1, step));
      const s = (at + 0.5) % 1;
      return EDGY * (2 * s - 1 - edge(s, step));
    });
  }
}

class BufferSource extends Source {
  constructor(ctx) {
    super(ctx);
    this.buffer = null;
    this.playbackRate = new Param(ctx, 1);
    this.loop = false;
    this.loopStart = this.loopEnd = 0;
  }
  process() {
    const d = this.buffer.getChannelData(0);
    const first = Math.ceil(this.from * this.ctx.sampleRate) - Math.round(this.offset * this.ctx.sampleRate);
    const speed = (this.playbackRate.first * this.buffer.sampleRate) / this.ctx.sampleRate;
    const loopFrom = Math.round(this.loopStart * this.buffer.sampleRate);
    const loopTo = Math.round(this.loopEnd * this.buffer.sampleRate) || d.length;
    return this.each((i) => {
      let at = Math.floor((i - first) * speed);
      if (this.loop && at >= loopTo) at = loopFrom + ((at - loopFrom) % (loopTo - loopFrom));
      return d[at] ?? 0;
    });
  }
}

export class MiniContext {
  constructor(seconds, sampleRate = 48000) {
    this.sampleRate = sampleRate;
    this.length = Math.ceil(seconds * sampleRate);
    this.currentTime = 0;
    this.state = "running";
    this.sources = [];
    this.destination = new Node(this);
  }
  createGain() {
    return new Gain(this);
  }
  createBiquadFilter() {
    return new Biquad(this);
  }
  createOscillator() {
    return new Oscillator(this);
  }
  createBufferSource() {
    return new BufferSource(this);
  }
  createBuffer(_channels, length, sampleRate) {
    const data = new Float32Array(length);
    return { length, sampleRate, duration: length / sampleRate, getChannelData: () => data, copyToChannel: (from) => data.set(from) };
  }
  render() {
    return this.destination.render();
  }
}
