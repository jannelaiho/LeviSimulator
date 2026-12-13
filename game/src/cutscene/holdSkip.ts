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
