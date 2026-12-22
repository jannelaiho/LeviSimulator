import { audio } from "../audio";
import type { VehicleKind } from "../sim/driveTypes";

const HORN_PITCH: Partial<Record<VehicleKind, number>> = { kicksled: 2.2, snowmobile: 1.4, snowcat: 0.5 };

/** The horn of the vehicle this player drives, or of one that stands at `at`. */
export function horn(kind: VehicleKind, at: { x: number; y: number; z: number } | null = null): void {
  const pitch = HORN_PITCH[kind] ?? 1;
  if (at) audio.playOutdoors("horn", at.x, at.y, at.z, { pitch, gain: 0.9, ref: 8 });
  else audio.play("horn", null, { pitch, gain: 0.9 });
}

export function stealSound(): void {
  audio.play("steal", null, { gain: 0.8 });
}

export function siren(volume: number): void {
  const st = audio.getSettings();
  volume *= st.muted ? 0 : st.master * st.sfx;
  const a = audio.e?.ctx;
  if (a?.state !== "running" || volume <= 0.01) return;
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
