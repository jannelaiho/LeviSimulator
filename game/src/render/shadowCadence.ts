export const SHADOW_INTERVAL_S = 1 / 30;

export class ShadowCadence {
  private elapsed = 0;

  reset(): void {
    this.elapsed = 0;
  }

  due(dt: number): boolean {
    this.elapsed += dt;
    if (this.elapsed < SHADOW_INTERVAL_S) return false;
    this.elapsed %= SHADOW_INTERVAL_S;
    return true;
  }
}
