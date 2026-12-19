import { adaptiveQuiet, quietFps } from "./adaptiveQuiet";

export const FPS_CHOICES = [30, 60, 0] as const;
export type FpsChoice = (typeof FPS_CHOICES)[number];
export const DEFAULT_FPS: FpsChoice = 60;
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
  // ms
  private interval = 1000 / 60;

  private lastLimit = 0;

  get timesWork(): boolean {
    return this.lastLimit === 0 || this.lastLimit >= 60;
  }

  set(fps: FpsChoice): void {
    this.fps = fps;
    adaptiveQuiet.reset();
    localStorage.setItem(KEY, String(fps));
  }

  limit(quiet: boolean): number {
    const fps = quietFps(this.fps, adaptiveQuiet.step);
    if (!quiet) return fps;
    return fps === 0 ? QUIET_FPS : Math.min(fps, QUIET_FPS);
  }

  due(now: number, limit: number): boolean {
    this.lastLimit = limit;
    const d = now - this.prev;
    this.prev = now;
    if (d > 0 && d < 100) this.interval += (d - this.interval) * 0.1;
    const gap = 1000 / limit;
    // a display at about the limit's rate (60.3 Hz against 60) draws every frame: skipping one shows as a hitch
    if (limit <= 0 || this.interval > gap * 0.95) return true;
    if (now < this.next - this.interval / 2) return false;
    this.next = now - this.next > gap ? now + gap : this.next + gap;
    return true;
  }
}

export const frameCap = new FrameCap();
