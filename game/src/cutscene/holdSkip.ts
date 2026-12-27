export const HOLD_SKIP_S = 0.9;
/** The most one picture counts, so that a tap during a single long stutter is never taken for a hold. */
const PICTURE_MAX_S = 0.35;
export const RELEASE = ["keyup", "pointerup", "pointercancel", "mouseup", "touchend", "touchcancel"] as const;

const CSS = `.hold-skip{position:absolute;right:calc(16px + env(safe-area-inset-right,0px));top:0;height:10vh;display:flex;flex-direction:column;justify-content:center;z-index:5;pointer-events:none;opacity:0;transition:opacity .15s;text-align:right;color:#fff;font:500 15px/1 var(--f-body,system-ui);letter-spacing:.02em}
.hold-skip.on{opacity:1}
.hold-skip b{display:block;height:3px;margin-top:6px;background:#ffffff40;border-radius:2px;overflow:hidden}
.hold-skip b i{display:block;height:100%;width:100%;background:#fff;transform-origin:left;transform:scaleX(0)}`;

export class HoldSkip {
  private t = -1;
  private countedTo = 0;
  private el: HTMLDivElement | null = null;
  private fill: HTMLElement | null = null;

  constructor(
    private app: HTMLElement,
    private onSkip: () => void,
  ) {}

  down(): void {
    if (this.t >= 0) return;
    this.t = 0;
    this.countedTo = performance.now();
    this.show(true);
  }

  up(): void {
    if (this.t < 0) return;
    this.t = -1;
    this.show(false);
  }

  get holding(): boolean {
    return this.t >= 0;
  }

  frame(dt: number): void {
    if (this.t < 0) return;
    const now = performance.now();
    // a film's own step is cut short on a slow device, where the hold would take many times as long as it says
    if (dt > 0) this.t += Math.max(dt, Math.min(PICTURE_MAX_S, (now - this.countedTo) / 1000));
    this.countedTo = now;
    if (this.fill) this.fill.style.transform = `scaleX(${Math.min(1, this.t / HOLD_SKIP_S)})`;
    if (this.t >= HOLD_SKIP_S) {
      this.up();
      this.onSkip();
    }
  }

  dispose(): void {
    this.el?.remove();
    this.el = null;
  }

  private show(on: boolean): void {
    if (!this.el) {
      if (!on) return;
      if (!document.getElementById("hold-skip-css")) {
        const st = document.createElement("style");
        st.id = "hold-skip-css";
        st.textContent = CSS;
        document.head.append(st);
      }
      const el = document.createElement("div");
      el.className = "hold-skip";
      el.innerHTML = `Keep holding to skip<b><i></i></b>`;
      this.fill = el.querySelector("i");
      this.app.append(el);
      this.el = el;
    }
    if (this.fill) this.fill.style.transform = "scaleX(0)";
    this.el.classList.toggle("on", on);
  }
}

export const TAKEN = ["keydown", "pointerdown", "mousedown", "click", "touchstart"] as const;
const HELD_SWALLOW_MS = 4000;
const SWALLOW_MS = 450;

export interface BoundHold {
  hold: HoldSkip;
  dispose(): void;
}

const films: (() => boolean)[] = [];

export function filmPlaying(): boolean {
  for (let i = 0; i < films.length; i++) if (films[i]()) return true;
  return false;
}

/** A film or the dream has the screen: cards and messages wait, and none of them takes a key. */
export const sceneTaken = (): boolean => filmPlaying() || document.documentElement.classList.contains("dreaming");

export function filmRunning(active: () => boolean): () => void {
  films.push(active);
  return () => {
    const at = films.indexOf(active);
    if (at >= 0) films.splice(at, 1);
  };
}

export function bindHoldSkip(app: HTMLElement, active: () => boolean, ready: () => boolean, onSkip: () => void): BoundHold {
  let swallowUntil = 0;
  const hold = new HoldSkip(app, () => {
    if (active()) onSkip();
    swallowUntil = performance.now() + HELD_SWALLOW_MS;
  });
  const forget = filmRunning(active);
  const swallow = (e: Event): void => {
    if (!active()) {
      if (performance.now() < swallowUntil && e.type !== "keydown") {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.type === "keydown" && (e as KeyboardEvent).key === "F12") return;
    e.preventDefault();
    e.stopPropagation();
    if (ready() && !(e.type === "keydown" && (e as KeyboardEvent).repeat)) hold.down();
  };
  const release = (): void => {
    hold.up();
    if (!active() && swallowUntil > performance.now() + SWALLOW_MS) swallowUntil = performance.now() + SWALLOW_MS;
  };
  for (const t of TAKEN) window.addEventListener(t, swallow, { capture: true, passive: false });
  for (const t of RELEASE) window.addEventListener(t, release, true);
  return {
    hold,
    dispose() {
      forget();
      for (const t of TAKEN) window.removeEventListener(t, swallow, { capture: true });
      for (const t of RELEASE) window.removeEventListener(t, release, true);
      hold.dispose();
    },
  };
}
