export const QUIET_STEPS = 4;

const WINDOW_MS = 10_000;
const HEAVY_WORK_MS_PER_S = 180;
const HEAVY_WINDOWS_TO_STEP = [3, 6, 6, 9];
const KEY = "levisim.quiet";

type Listener = (step: number) => void;

export class AdaptiveQuiet {
  enabled = typeof localStorage === "undefined" || localStorage.getItem(KEY) !== "0";
  step = 0;
  private listeners: Listener[] = [];
  private windowMs = 0;
  private workMs = 0;
  private heavy = 0;

  onChange(fn: Listener): void {
    this.listeners.push(fn);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    localStorage.setItem(KEY, on ? "1" : "0");
    this.reset();
  }

  reset(): void {
    this.windowMs = 0;
    this.workMs = 0;
    this.heavy = 0;
    if (this.step === 0) return;
    this.step = 0;
    for (const f of this.listeners) f(0);
  }

  pause(): void {
    this.windowMs = 0;
    this.workMs = 0;
  }

  sample(elapsedMs: number, workMs: number): void {
    if (!this.enabled || this.step >= QUIET_STEPS) return;
    this.windowMs += elapsedMs;
    this.workMs += workMs;
    if (this.windowMs < WINDOW_MS) return;
    const heavy = (this.workMs * 1000) / this.windowMs > HEAVY_WORK_MS_PER_S;
    this.windowMs = 0;
    this.workMs = 0;
    this.heavy = heavy ? this.heavy + 1 : Math.max(0, this.heavy - 2);
    if (this.heavy < HEAVY_WINDOWS_TO_STEP[this.step]) return;
    this.heavy = 0;
    this.step++;
    console.info("[gfx] quiet mode step", this.step);
    for (const f of this.listeners) f(this.step);
  }
}

export const adaptiveQuiet = new AdaptiveQuiet();

export function quietDpr(tierDpr: number, step: number): number {
  if (step >= 4) return 1;
  return step >= 2 ? Math.max(1, tierDpr - 0.35) : tierDpr;
}

export const EARLY_FPS = 40;

export function quietFps(fps: number, step: number, fastDisplay = true): number {
  if (step < 1) return fps;
  if (step < 3) return fastDisplay && (fps === 0 || fps > EARLY_FPS) ? EARLY_FPS : fps;
  return Math.min(fps || 60, 30);
}
