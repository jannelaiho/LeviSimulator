/**
 * Ski take-off helpers for natural crests and shaped snow slopes.
 * Pure logic keeps the crest threshold and launch scaling testable without a renderer.
 */

export const SKI_CREST_MIN_SPEED = 7.5;
export const SKI_CREST_GAP_M = 0.25;
const G = 9.81;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function skiCrestLaunch(nextHeight: number, groundHeight: number, speed: number, dt: number): boolean {
  const gap = nextHeight - groundHeight;
  return (gap > SKI_CREST_GAP_M && speed > SKI_CREST_MIN_SPEED) || (gap > 0.012 && speed > 8 && (gap / dt) * (gap / dt) > 2 * G * 0.12);
}

export function skiCrestPop(speed: number, normalY: number): number {
  const speedLevel = clamp((speed - SKI_CREST_MIN_SPEED) / 12.5, 0, 1);
  const slopeLevel = clamp((1 - clamp(normalY, 0, 1)) / 0.55, 0, 1);
  return Math.min(4.6, 1.3 + 2.1 * speedLevel + 1.35 * slopeLevel);
}
