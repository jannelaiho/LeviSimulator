/** Keyboard + mouse. Turns raw input into SimInput (continuous) and key-press callbacks (commands). */
import { lookDelta } from "../ui/prefs";
import type { SimInput } from "../sim";
import { TOUCH } from "../ui/device";
import { typesIntoField } from "../ui/typing";

export class Controls {
  private keys = new Set<string>();
  private jumpPulse = false;
  private jumpArmed = false;
  private jumpRelease = false;
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  private on = true;
  get enabled(): boolean {
    return this.on;
  }
  set enabled(v: boolean) {
    this.on = v;
    if (!v) this.jumpArmed = false;
  }
  /** The arrow keys turn instead of walk (the phone camera), so they stay out of sample(). */
  arrowLook = false;
  onPress: (code: string, e: KeyboardEvent) => void = () => {};
  onRelease: (code: string) => void = () => {};
  jumpBlocked: () => boolean = () => false;
  onMouse: (button: number, e: MouseEvent) => void = () => {};
  stick: { x: number; y: number; run: boolean } | null = null;
  private touchLock = false;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      if (typesIntoField(e)) return;
      // Tab must never reach the browser (it moves focus to the address bar), repeats included
      if (e.code === "Space" || e.code === "Tab") e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "Space") {
        this.jumpArmed = false;
        if (this.enabled) this.jumpPulse = true;
      }
      this.onPress(e.code, e);
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
      if (e.code === "Space" && this.jumpArmed && this.enabled && !this.jumpBlocked()) this.jumpRelease = true;
      if (e.code === "Space") this.jumpArmed = false;
      this.onRelease(e.code);
    });
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.jumpArmed = false;
    });
    document.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement === this.canvas) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    canvas.addEventListener("mousedown", (e) => {
      if (this.locked && this.enabled) this.onMouse(e.button, e);
    });
    // a lock request still pending when an overlay opened is granted afterwards: hand it straight back
    document.addEventListener("pointerlockchange", () => {
      if (document.pointerLockElement === this.canvas && !this.wantLock) document.exitPointerLock?.();
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener(
      "wheel",
      (e) => {
        this.wheel += Math.sign(e.deltaY);
        e.preventDefault();
      },
      { passive: false },
    );
  }

  get locked(): boolean {
    if (TOUCH || typeof this.canvas.requestPointerLock !== "function") return this.touchLock;
    return document.pointerLockElement === this.canvas;
  }

  private wantLock = false;

  lock(): void {
    this.wantLock = true;
    if (TOUCH) return void (this.touchLock = true);
    if (typeof this.canvas.requestPointerLock !== "function") return void (this.touchLock = true);
    if (!this.locked) {
      try {
        const r = this.canvas.requestPointerLock() as Promise<void> | undefined;
        r?.catch?.(() => {});
      } catch {}
    }
  }

  /** when the game last asked to release the mouse itself, to tell that from the browser's own release (Esc) */
  unlockAskedAt = -Infinity;

  unlock(): void {
    this.wantLock = false;
    this.unlockAskedAt = performance.now();
    if (TOUCH) return void (this.touchLock = false);
    if (typeof this.canvas.requestPointerLock !== "function") return void (this.touchLock = false);
    if (this.locked) document.exitPointerLock?.();
  }

  armJump(): void {
    this.jumpArmed = this.enabled && this.keys.has("Space");
  }

  cancelJump(): void {
    this.jumpPulse = false;
    this.dropCharge();
  }

  dropCharge(): void {
    this.jumpArmed = false;
    this.jumpRelease = false;
  }

  /** Held right now, even while input is off. */
  held(code: string): boolean {
    return this.keys.has(code);
  }

  down(code: string): boolean {
    return this.enabled && this.keys.has(code);
  }

  sample(camYaw: number, out: SimInput): SimInput {
    const ar = !this.arrowLook;
    out.forward = (this.down("KeyW") || (ar && this.down("ArrowUp")) ? 1 : 0) - (this.down("KeyS") || (ar && this.down("ArrowDown")) ? 1 : 0);
    out.right = (this.down("KeyD") || (ar && this.down("ArrowRight")) ? 1 : 0) - (this.down("KeyA") || (ar && this.down("ArrowLeft")) ? 1 : 0);
    out.run = this.down("ShiftLeft") || this.down("ShiftRight");
    const st = this.enabled ? this.stick : null; // joystick, unless keys already steer
    if (st && !out.forward && !out.right) {
      out.forward = st.y;
      out.right = st.x;
      out.run ||= st.run;
    }
    out.jump = this.enabled && this.jumpPulse;
    this.jumpPulse = false;
    out.jumpHeld = this.enabled && this.down("Space");
    out.jumpCharge = this.jumpArmed || this.jumpRelease;
    out.jumpRelease = this.jumpRelease;
    this.jumpRelease = false;
    out.camYaw = camYaw;
    out.handbrake = this.down("Space");
    out.brush = this.down("KeyB");
    return out;
  }

  consumeMouse(): { dx: number; dy: number; wheel: number } {
    const l = lookDelta(this.mouseDX, this.mouseDY);
    const r = { dx: l.dx, dy: l.dy, wheel: this.wheel };
    this.mouseDX = this.mouseDY = this.wheel = 0;
    return r;
  }
}
