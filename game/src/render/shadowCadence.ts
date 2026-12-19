export const SHADOW_INTERVAL_S = 1 / 30;
export const SHADOW_IDLE_INTERVAL_S = 1 / 20;
export const SHADOW_IDLE_SPEED = 1;

export class ShadowCadence {
  private elapsed = 0;

  reset(): void {
    this.elapsed = 0;
  }

  due(dt: number, interval = SHADOW_INTERVAL_S): boolean {
    this.elapsed += dt;
    if (this.elapsed < interval) return false;
    this.elapsed %= interval;
    return true;
  }
}
