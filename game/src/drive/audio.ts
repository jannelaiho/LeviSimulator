/** Horn (via the shared audio engine) and a tiny siren that honours the mute / volume settings. */
import { audio } from "../audio";

let ctx: AudioContext | null = null;
function ac(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Two-tone car horn ("TÖÖT"). */
export function horn(kind: "car" | "snowmobile" | "kicksled" | "snowcat" = "car"): void {
  const pitch = kind === "kicksled" ? 2.2 : kind === "snowmobile" ? 1.4 : kind === "snowcat" ? 0.5 : 1;
  audio.play("horn", null, { pitch, gain: 0.9 });
}

/** Ski-theft / pickup clatter. */
export function stealSound(): void {
  audio.play("steal", null, { gain: 0.8 });
}

/** One "nii-nau" cycle of a siren at the given volume (0..1). */
export function siren(volume: number): void {
  const st = audio.getSettings();
  volume *= st.muted ? 0 : st.master * st.sfx;
  const a = ac();
  if (!a || volume <= 0.01) return;
  const t = a.currentTime;
  const g = a.createGain();
  g.gain.value = 0.05 * volume;
  g.connect(a.destination);
  const o = a.createOscillator();
  o.type = "square";
  o.frequency.setValueAtTime(740, t);
  o.frequency.setValueAtTime(590, t + 0.5);
  o.connect(g);
  o.start(t);
  o.stop(t + 1.0);
}
