/** Keyboard + mouse. Turns raw input into SimInput (continuous) and key-press callbacks (commands). */
import { lookDelta } from "../ui/prefs";
import type { SimInput } from "../sim";
import { TOUCH } from "../ui/device"; // (mobile)

export class Controls {
  private keys = new Set<string>();
  private jumpPulse = false;
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  /** When false (menus open), movement keys are ignored. */
  enabled = true;
  onPress: (code: string, e: KeyboardEvent) => void = () => {};
  onRelease: (code: string) => void = () => {};
  /** Mouse button pressed while the pointer is locked (0 = left, 2 = right). */
  onMouse: (button: number, e: MouseEvent) => void = () => {};
  /** (mobile) virtual joystick (src/ui/touch.ts): x = right, y = forward, -1..1; null = not touched */
  stick: { x: number; y: number; run: boolean } | null = null;
  /** (mobile) no pointer lock on touch: "locked" = the game (not a menu) has the input */
  private touchLock = false;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      // Tab must never reach the browser (it moves focus to the address bar), repeats included
      if (e.code === "Space" || e.code === "Tab") e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "Space" && this.enabled) this.jumpPulse = true;
      this.onPress(e.code, e);
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
      this.onRelease(e.code);
    });
    window.addEventListener("blur", () => this.keys.clear());
    document.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement === this.canvas) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    canvas.addEventListener("mousedown", (e) => {
      if (this.locked && this.enabled) this.onMouse(e.button, e);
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
    if (TOUCH || typeof this.canvas.requestPointerLock !== "function") return this.touchLock; // (mobile)
    return document.pointerLockElement === this.canvas;
  }

  lock(): void {
    if (TOUCH) return void (this.touchLock = true); // (mobile)
    if (typeof this.canvas.requestPointerLock !== "function") return void (this.touchLock = true); // (mobile) iOS: no Pointer Lock API
    if (!this.locked) {
      // requestPointerLock returns a promise in modern browsers; ignore failures (no user gesture)
      try {
        const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        r?.catch?.(() => {});
      } catch {
        /* (mobile) unsupported / not allowed */
      }
    }
  }

  unlock(): void {
    if (TOUCH) return void (this.touchLock = false); // (mobile)
    if (typeof this.canvas.requestPointerLock !== "function") return void (this.touchLock = false); // (mobile)
    if (this.locked) document.exitPointerLock?.();
  }

  /** (fight2) Swallow the jump the last Space press queued (Space while guarding = dodge). */
  cancelJump(): void {
    this.jumpPulse = false;
  }

  down(code: string): boolean {
    return this.enabled && this.keys.has(code);
  }

  /** Continuous input for one sim tick. The jump is a one-tick pulse. */
  sample(camYaw: number, out: SimInput): SimInput {
    out.forward = (this.down("KeyW") || this.down("ArrowUp") ? 1 : 0) - (this.down("KeyS") || this.down("ArrowDown") ? 1 : 0);
    out.right = (this.down("KeyD") || this.down("ArrowRight") ? 1 : 0) - (this.down("KeyA") || this.down("ArrowLeft") ? 1 : 0);
    out.run = this.down("ShiftLeft") || this.down("ShiftRight");
    const st = this.enabled ? this.stick : null; // (mobile) joystick, unless keys already steer
    out.xcAuto = false; // (xc)
    if (st && !out.forward && !out.right) {
      out.forward = st.y;
      out.right = st.x;
      out.run ||= st.run;
      out.xcAuto = st.y > 0.5; // (xc) stick held forward: XC strides keep their own rhythm (sim/xc.ts)
    }
    out.jump = this.enabled && this.jumpPulse;
    this.jumpPulse = false;
    out.jumpHeld = this.enabled && this.down("Space"); // (jumphold)
    out.camYaw = camYaw;
    out.handbrake = this.down("Space");
    out.brush = this.down("KeyB");
    return out;
  }

  consumeMouse(): { dx: number; dy: number; wheel: number } {
    const l = lookDelta(this.mouseDX, this.mouseDY); // sensitivity / invert (src/ui/prefs.ts)
    const r = { dx: l.dx, dy: l.dy, wheel: this.wheel };
    this.mouseDX = this.mouseDY = this.wheel = 0;
    return r;
  }
}
