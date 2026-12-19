export const SHADOW_SMALL_RADIUS = 6;
export const SHADOW_SMALL_REACH = 40;
export const SHADOW_REACH_HYSTERESIS = 5;
export const SHADOW_FLAG_INTERVAL_S = 0.5;

export function dropsFromShadowPass(distanceSq: number, radius: number, casting: boolean): boolean {
  if (radius >= SHADOW_SMALL_RADIUS) return false;
  const reach = casting ? SHADOW_SMALL_REACH + SHADOW_REACH_HYSTERESIS : SHADOW_SMALL_REACH;
  return distanceSq > reach * reach;
}
