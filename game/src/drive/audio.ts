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
  const e = audio.e;
  if (e?.ctx.state !== "running" || volume <= 0.01) return;
  const t = e.ctx.currentTime;
  const o = e.osc("square", 740, t, 0.95, e.gain(0.11 * volume, e.sfx));
  o.frequency.setValueAtTime(590, t + 0.5);
}
