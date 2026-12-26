import { defSfx, sfxBurst as burst, sfxTone as tone } from "../audio/sfx";

const TUNE = [784, 988, 1175, 988, 1319, 1175];

defSfx("foundRing", 2, 1.6, (e, t, out, g, p) => {
  for (let i = 0; i < TUNE.length; i++) {
    tone(e, t + i * 0.17, out, "triangle", TUNE[i] * p, 0.2 * g, 0.003, 0.22);
    tone(e, t + i * 0.17, out, "sine", TUNE[i] * 2 * p, 0.06 * g, 0.002, 0.1);
  }
  for (const at of [0, 0.55]) burst(e, t + at, out, "bandpass", 170 * p, 6, 0.35 * g, 0.02, 0.35);
});

defSfx("foundBuzz", 2, 0.7, (e, t, out, g, p) => {
  for (const at of [0, 0.28]) {
    tone(e, t + at, out, "square", 155 * p, 0.05 * g, 0.01, 0.2);
    burst(e, t + at, out, "bandpass", 190 * p, 5, 0.3 * g, 0.01, 0.2);
  }
});

defSfx("foundAlarm", 2, 1.5, (e, t, out, g, p) => {
  for (let i = 0; i < 6; i++) tone(e, t + i * 0.22, out, "square", (i % 2 ? 1320 : 1760) * p, 0.08 * g, 0.004, 0.2);
});
