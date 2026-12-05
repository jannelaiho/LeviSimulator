/**
 * (season) Procedural firework sounds, registered with the game's one-shot engine (audio/sfx.ts defSfx).
 * Played through audio.play(name, pos, { delay }) with the delay = distance / speed of sound, so a burst 1 km
 * away flashes ~3 s before you hear it.
 *
 *   fwBoom     the burst: a chest thump + a long rumble, and an echo off the fells (v = 0 small .. 2 big shell)
 *   fwLaunch   the mortar: a hollow "thoomp" at the launch site
 *   fwCrackle  crackling stars: dozens of tiny pops over a second or two
 *   fwWhistle  a hand-held rocket's whistle going up
 */
import { defSfx, sfxBurst as burst, sfxTone as tone } from "../audio/sfx";
import { rnd } from "../audio/engine";

defSfx("fwBoom", 9, 3.2, (e, t, out, g, p, v) => {
  const big = 0.7 + 0.3 * v;
  tone(e, t, out, "sine", 62 * p, 0.95 * g * big, 0.004, 0.55, 28); // the chest thump
  burst(e, t, out, "lowpass", 900 * p, 0.6, 0.75 * g * big, 0.003, 0.18, true); // the crack of the burst charge
  burst(e, t + 0.02, out, "lowpass", 260 * p, 0.7, 0.55 * g * big, 0.05, 1.6, true); // rolling rumble
  burst(e, t + 0.01, out, "bandpass", 1800 * p, 0.8, 0.12 * g, 0.002, 0.08); // the bright edge
  // the echo off the fells: later, duller, quieter
  const echo = rnd(0.7, 1.4);
  tone(e, t + echo, out, "sine", 55 * p, 0.25 * g * big, 0.02, 0.6, 30);
  burst(e, t + echo, out, "lowpass", 220 * p, 0.7, 0.25 * g * big, 0.08, 1.2, true);
});

defSfx("fwLaunch", 3, 0.8, (e, t, out, g, p) => {
  tone(e, t, out, "sine", 140 * p, 0.6 * g, 0.003, 0.22, 48);
  burst(e, t, out, "lowpass", 700 * p, 0.8, 0.5 * g, 0.002, 0.12, true);
  burst(e, t + 0.03, out, "bandpass", 2400 * p, 1.2, 0.08 * g, 0.01, 0.5); // the shell's hiss going up
});

defSfx("fwCrackle", 24, 2.2, (e, t, out, g, p) => {
  const n = 22;
  for (let i = 0; i < n; i++) {
    const dt = rnd(0, 1.8) * (0.4 + 0.6 * (i / n));
    burst(e, t + dt, out, "bandpass", rnd(1500, 4200) * p, rnd(2, 5), rnd(0.08, 0.22) * g, 0.001, rnd(0.008, 0.025));
  }
});

defSfx("fwWhistle", 2, 2.0, (e, t, out, g, p) => {
  const o = tone(e, t, out, "sine", 2300 * p, 0.12 * g, 0.05, 1.5, 900 * p);
  o.detune.setValueAtTime(0, t);
  for (let k = 1; k < 12; k++) o.detune.linearRampToValueAtTime(k % 2 ? 40 : -40, t + k * 0.12);
  burst(e, t, out, "highpass", 3000 * p, 0.7, 0.05 * g, 0.05, 1.4);
});
