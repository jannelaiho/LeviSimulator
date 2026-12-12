// How many frames a second the game draws. Browsers fire requestAnimationFrame at the display's rate, which is
// 120 Hz on a MacBook, so an uncapped loop draws twice the frames a 60 Hz screen would and keeps the fans busy.

/** Frame-rate choices in the settings; 0 draws at the display's rate. */
export const FPS_CHOICES = [30, 60, 0] as const;
export type FpsChoice = (typeof FPS_CHOICES)[number];
export const DEFAULT_FPS: FpsChoice = 60;
/** The rate while nothing needs smooth motion: the title screen, a menu, the map, or a window without focus. */
export const QUIET_FPS = 30;

const KEY = "levisim.fps";

export function readFpsSetting(): FpsChoice {
  const s = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
  const v = Number(s);
  return s !== null && (FPS_CHOICES as readonly number[]).includes(v) ? (v as FpsChoice) : DEFAULT_FPS;
}

export class FrameCap {
  fps: FpsChoice = readFpsSetting();
  private next = 0;
  private prev = 0;
  /** Running estimate of the display's frame interval, in ms. */
  private interval = 1000 / 60;

  private lastLimit = 0;

  /** Whether frame times show the work a frame takes: a 30 fps limit makes every frame look slow. */
  get timesWork(): boolean {
    return this.lastLimit === 0 || this.lastLimit >= 60;
  }

  set(fps: FpsChoice): void {
    this.fps = fps;
    localStorage.setItem(KEY, String(fps));
  }

  /** The rate to draw at now: the player's choice, or the quiet rate when it is lower and nothing moves fast. */
  limit(quiet: boolean): number {
    if (!quiet) return this.fps;
    return this.fps === 0 ? QUIET_FPS : Math.min(this.fps, QUIET_FPS);
  }

  /**
   * Call on every animation frame with its timestamp; true when this one should be drawn. Draw times follow a
   * schedule rather than the last draw, so a 144 Hz display still averages the limit instead of every third frame.
   */
  due(now: number, limit: number): boolean {
    this.lastLimit = limit;
    const d = now - this.prev;
    this.prev = now;
    if (d > 0 && d < 100) this.interval += (d - this.interval) * 0.1;
    const gap = 1000 / limit;
    // a display at about the limit's rate (60.3 Hz against 60) draws every frame: skipping one shows as a hitch
    if (limit <= 0 || this.interval > gap * 0.95) return true;
    // half a display frame of slack, so timestamp jitter does not push a draw to the frame after
    if (now < this.next - this.interval / 2) return false;
    // a long stall or a lower limit than before restarts the schedule instead of drawing a burst to catch up
    this.next = now - this.next > gap ? now + gap : this.next + gap;
    return true;
  }
}

export const frameCap = new FrameCap();
