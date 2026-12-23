export const SETTLE_MS = 2500;
export const WINDOW_MS = 4000;
const MIN_FRAMES = 8;
const LONGEST_FRAME_MS = 1000;

const SLOW_FRAME_MS = 36;
const STEADY_FRAME_MS = 22;
const SLOW_SHARE = 1 / 3;
const UNSTEADY_SHARE = 1 / 4;

/**
 * Judges the pace of play in windows of a few seconds, by how many frames were late. One very long frame counts as one
 * late frame, so a loading pause or a tab in the background does not read as a slow device.
 */
export class PaceWatch {
  slowWindows = 0;
  steadyMs = 0;
  private settle = SETTLE_MS;
  private ms = 0;
  private frames = 0;
  private slow = 0;
  private unsteady = 0;

  restart(): void {
    this.slowWindows = 0;
    this.steadyMs = 0;
    this.settle = SETTLE_MS;
    this.rest();
  }

  rest(): void {
    this.ms = 0;
    this.frames = 0;
    this.slow = 0;
    this.unsteady = 0;
  }

  /** `limit` is the frame rate the game holds itself to, 0 for none. True when a window has just been judged. */
  sample(elapsedMs: number, limit: number): boolean {
    const took = Math.min(elapsedMs, LONGEST_FRAME_MS);
    if (this.settle > 0) {
      this.settle -= took;
      return false;
    }
    const gap = limit > 0 ? 1000 / limit : 0;
    this.ms += took;
    this.frames++;
    if (elapsedMs > Math.max(SLOW_FRAME_MS, gap * 1.35)) this.slow++;
    if (elapsedMs > Math.max(STEADY_FRAME_MS, gap * 1.15)) this.unsteady++;
    if (this.ms < WINDOW_MS || this.frames < MIN_FRAMES) return false;
    if (this.slow >= this.frames * SLOW_SHARE) {
      this.slowWindows++;
      this.steadyMs = 0;
    } else {
      this.slowWindows = 0;
      if (this.unsteady <= this.frames * UNSTEADY_SHARE) this.steadyMs += this.ms;
    }
    this.rest();
    return true;
  }
}
