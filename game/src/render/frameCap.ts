import { adaptiveQuiet, EARLY_FPS, quietFps } from "./adaptiveQuiet";

export const FPS_CHOICES = [30, 60, 0] as const;
export type FpsChoice = (typeof FPS_CHOICES)[number];
export const DEFAULT_FPS: FpsChoice = 60;
export const QUIET_FPS = 30;
export const COVERED_MS = 500;

const KEY = "levisim.fps";
const CAP_KEY = "levisim.fastcap";
const FAST_DISPLAY_MS = 9.5;
const SLOW_DISPLAY_MS = 13;

export function readFastCap(): boolean {
  return typeof localStorage === "undefined" || localStorage.getItem(CAP_KEY) !== "0";
}

export function readFpsSetting(): FpsChoice {
  const s = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
  const v = Number(s);
  return s !== null && (FPS_CHOICES as readonly number[]).includes(v) ? (v as FpsChoice) : DEFAULT_FPS;
}

export class FrameCap {
  fps: FpsChoice = readFpsSetting();
  fastCap = readFastCap();
  private next = 0;
  private prev = 0;
  // ms
  private interval = 1000 / 60;

  private lastLimit = 0;
  private fastDisplay = false;

  get timesWork(): boolean {
    return this.lastLimit === 0 || this.lastLimit >= EARLY_FPS;
  }

  set(fps: FpsChoice): void {
    this.fps = fps;
    adaptiveQuiet.reset();
    localStorage.setItem(KEY, String(fps));
  }

  setFastCap(on: boolean): void {
    this.fastCap = on;
    localStorage.setItem(CAP_KEY, on ? "1" : "0");
  }

  limit(quiet: boolean): number {
    if (this.interval < FAST_DISPLAY_MS) this.fastDisplay = true;
    else if (this.interval > SLOW_DISPLAY_MS) this.fastDisplay = false;
    const fast = this.fastDisplay;
    let fps = quietFps(this.fps, adaptiveQuiet.step, fast);
    if (this.fastCap && fast && (fps === 0 || fps > EARLY_FPS)) fps = EARLY_FPS;
    if (!quiet) return fps;
    return fps === 0 ? QUIET_FPS : Math.min(fps, QUIET_FPS);
  }

  private coveredAt = 0;

  coveredDue(now: number): boolean {
    if (now - this.coveredAt < COVERED_MS && now >= this.coveredAt) return false;
    this.coveredAt = now;
    return true;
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
