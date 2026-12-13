/**
 * Skipping a film takes a press and hold, so a stray tap or key does not end it: any key, click or touch starts a
 * short fill bar at the bottom of the screen, and letting go early empties it. The caller feeds it the events it
 * already swallows and the frame time; `onSkip` runs once when the bar is full.
 */

/** seconds to hold */
export const HOLD_SKIP_S = 0.9;
/** the events that end a hold */
export const RELEASE = ["keyup", "pointerup", "pointercancel", "mouseup", "touchend", "touchcancel"] as const;

const CSS = `.hold-skip{position:absolute;left:50%;bottom:calc(11vh + env(safe-area-inset-bottom,0px));width:min(220px,50vw);transform:translateX(-50%);z-index:5;pointer-events:none;opacity:0;transition:opacity .25s;text-align:center;color:#fff;font:500 12px/1 var(--f-body,system-ui);letter-spacing:.02em}
.hold-skip.on{opacity:1}
.hold-skip b{display:block;height:3px;margin-top:7px;background:#ffffff40;border-radius:2px;overflow:hidden}
.hold-skip b i{display:block;height:100%;width:100%;background:#fff;transform-origin:left;transform:scaleX(0)}`;

export class HoldSkip {
  private t = -1;
  private el: HTMLDivElement | null = null;
  private fill: HTMLElement | null = null;

  constructor(
    private app: HTMLElement,
    private onSkip: () => void,
  ) {}

  /** a key, click or touch went down: starts the hold unless one is under way */
  down(): void {
    if (this.t >= 0) return;
    this.t = 0;
    this.show(true);
  }

  /** the key or finger came up before the bar filled */
  up(): void {
    if (this.t < 0) return;
    this.t = -1;
    this.show(false);
  }

  get holding(): boolean {
    return this.t >= 0;
  }

  /** Per frame while the film plays. */
  frame(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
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

/** the events a film swallows so they do not reach the game underneath */
export const TAKEN = ["keydown", "pointerdown", "mousedown", "click", "touchstart"] as const;
/** ms a held skip swallows clicks at most while the key or finger is still down */
const HELD_SWALLOW_MS = 4000;
/** ms after a skip in which a click or tap still to come is swallowed */
const SWALLOW_MS = 450;

export interface BoundHold {
  hold: HoldSkip;
  dispose(): void;
}

/**
 * Wires a HoldSkip to the window for a film that runs only while `active()` is true: every key, click or touch is
 * kept from the game and starts the hold once `ready()` (so the key that began the film cannot end it); the click
 * or tap when the finger lifts after a skip is swallowed too. The film calls `hold.frame(dt)` each frame.
 */
export function bindHoldSkip(app: HTMLElement, active: () => boolean, ready: () => boolean, onSkip: () => void): BoundHold {
  let swallowUntil = 0;
  const hold = new HoldSkip(app, () => {
    if (active()) onSkip();
    swallowUntil = performance.now() + HELD_SWALLOW_MS;
  });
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
      for (const t of TAKEN) window.removeEventListener(t, swallow, { capture: true });
      for (const t of RELEASE) window.removeEventListener(t, release, true);
      hold.dispose();
    },
  };
}
