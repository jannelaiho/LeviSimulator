/**
 * Pre-rendered ambience beds: the crowd-babble loop (OfflineAudioContext) and the fire-crackle buffer.
 * (audio polish) The venue music now comes from the procedural song generator (songs.ts, bank.ts, playlist.ts);
 * the old 8-bar loops that lived here were removed.
 */
import { noiseBuffer } from "./engine";
import { rng } from "./songs";

/** Fold the tail past `loop` samples back into the start so the buffer loops seamlessly. */
function folded(c: BaseAudioContext, src: AudioBuffer, loop: number): AudioBuffer {
  const out = c.createBuffer(src.numberOfChannels, loop, src.sampleRate);
  for (let ch = 0; ch < src.numberOfChannels; ch++) {
    const s = src.getChannelData(ch);
    const d = out.getChannelData(ch);
    d.set(s.subarray(0, loop));
    for (let i = loop; i < s.length; i++) d[i - loop] += s[i];
  }
  return out;
}

const VOWELS: [number, number][] = [
  [730, 1090],
  [270, 2290],
  [530, 1840],
  [300, 870],
  [570, 840],
  [440, 1020],
  [660, 1720],
  [390, 1990],
];

/** Crowd babble: several formant "talkers" with random syllables and phrase pauses (8 s loop). */
export async function renderBabble(target: BaseAudioContext, talkers = 7, seconds = 8, seed = 7): Promise<AudioBuffer> {
  const sr = target.sampleRate;
  const loop = Math.round(seconds * sr);
  const c = new OfflineAudioContext(1, loop + sr, sr);
  const r = rng(seed);
  const out = c.createGain();
  out.gain.value = 0.5;
  out.connect(c.destination);
  const nb = noiseBuffer(c, 1, "white");
  for (let k = 0; k < talkers; k++) {
    const base = 95 + r() * 150;
    const tk = c.createGain();
    tk.gain.value = 0.5 + r() * 0.6;
    tk.connect(out);
    let t = r() * 0.8;
    while (t < seconds) {
      const syl = 2 + Math.floor(r() * 7);
      for (let s = 0; s < syl && t < seconds; s++) {
        const d = 0.07 + r() * 0.15;
        const [F1, F2] = VOWELS[Math.floor(r() * VOWELS.length)];
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + d * 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        g.connect(tk);
        const pre = c.createGain();
        for (const [f, q] of [
          [F1, 5],
          [F2, 8],
        ] as const) {
          const b = c.createBiquadFilter();
          b.type = "bandpass";
          b.frequency.value = f * (0.9 + r() * 0.2);
          b.Q.value = q;
          pre.connect(b).connect(g);
        }
        const o = c.createOscillator();
        o.type = "sawtooth";
        const f0 = base * (1 + 0.15 * Math.sin(t * 3 + k)) * (1 - (s / syl) * 0.12);
        o.frequency.setValueAtTime(f0, t);
        o.frequency.linearRampToValueAtTime(f0 * (0.9 + r() * 0.2), t + d);
        o.connect(pre);
        o.start(t);
        o.stop(t + d + 0.02);
        if (r() < 0.35) {
          // consonant
          const n = c.createBufferSource();
          n.buffer = nb;
          const hp = c.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = 2500 + r() * 3000;
          const ng = c.createGain();
          ng.gain.value = 0.15;
          n.connect(hp).connect(ng).connect(tk);
          n.start(t, r(), 0.03);
        }
        t += d + 0.02 + r() * 0.05;
      }
      t += 0.25 + r() * 1.1;
    }
  }
  return folded(target, await c.startRendering(), loop);
}

/** Fire crackle: a soft roar plus random pops and snaps (4 s loop). */
export function crackleBuffer(c: BaseAudioContext, seconds = 4): AudioBuffer {
  const sr = c.sampleRate;
  const len = Math.floor(sr * seconds);
  const b = c.createBuffer(1, len, sr);
  const d = b.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp += 0.05 * (Math.random() * 2 - 1 - lp);
    d[i] = lp * 0.35;
  }
  const pops = Math.floor(seconds * 14);
  for (let k = 0; k < pops; k++) {
    const at = Math.floor(Math.random() * len);
    const amp = Math.pow(Math.random(), 2.5) * 0.9 + 0.05;
    const dur = Math.floor(sr * (0.002 + Math.random() * 0.012));
    let hp = 0;
    for (let i = 0; i < dur; i++) {
      const j = (at + i) % len;
      const n = Math.random() * 2 - 1;
      hp = n - hp * 0.3;
      d[j] += hp * amp * Math.pow(1 - i / dur, 3);
    }
  }
  return b;
}
