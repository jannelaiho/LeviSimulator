export const SETTLE_MS = 2500;
export const WINDOW_MS = 4000;
const MIN_FRAMES = 8;
const LONGEST_FRAME_MS = 1000;
const PAUSE_MS = 100;

const SLOW_FRAME_MS = 36;
const STEADY_MEAN_MS = 22;
const SLOW_SHARE = 1 / 3;

/**
 * Judges the pace of play in windows of a few seconds, slow by the share of late frames, steady by their mean (a 90 Hz screen
 * held to 60 fps alternates between one and two refreshes). One very long frame is one late frame, so a loading pause or a tab in the background does not read as a slow device.
 */
export class PaceWatch {
  slowWindows = 0;
  steadyMs = 0;
  private settle = SETTLE_MS;
  private ms = 0;
  private frames = 0;
  private slow = 0;
  private paceMs = 0;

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
    this.paceMs = 0;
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
    this.paceMs += Math.min(elapsedMs, PAUSE_MS);
    if (this.ms < WINDOW_MS || this.frames < MIN_FRAMES) return false;
    if (this.slow >= this.frames * SLOW_SHARE) {
      this.slowWindows++;
      this.steadyMs = 0;
    } else {
      this.slowWindows = 0;
      if (this.paceMs / this.frames < Math.max(STEADY_MEAN_MS, gap * 1.15)) this.steadyMs += this.ms;
    }
    this.rest();
    return true;
  }
}
