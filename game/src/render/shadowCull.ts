export const SHADOW_SMALL_RADIUS = 6;
export const SHADOW_SMALL_REACH = 40;
export const SHADOW_FLAG_INTERVAL_S = 0.5;

export function dropsFromShadowPass(distanceSq: number, radius: number): boolean {
  return radius < SHADOW_SMALL_RADIUS && distanceSq > SHADOW_SMALL_REACH * SHADOW_SMALL_REACH;
}
