/** Keyboard + mouse. Turns raw input into SimInput (continuous) and key-press callbacks (commands). */
import type { SimInput } from "../sim";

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
    return document.pointerLockElement === this.canvas;
  }

  lock(): void {
    if (!this.locked) {
      // requestPointerLock returns a promise in modern browsers; ignore failures (no user gesture)
      const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => {});
    }
  }

  unlock(): void {
    if (this.locked) document.exitPointerLock();
  }

  down(code: string): boolean {
    return this.enabled && this.keys.has(code);
  }

  /** Continuous input for one sim tick. The jump is a one-tick pulse. */
  sample(camYaw: number, out: SimInput): SimInput {
    out.forward = (this.down("KeyW") || this.down("ArrowUp") ? 1 : 0) - (this.down("KeyS") || this.down("ArrowDown") ? 1 : 0);
    out.right = (this.down("KeyD") || this.down("ArrowRight") ? 1 : 0) - (this.down("KeyA") || this.down("ArrowLeft") ? 1 : 0);
    out.run = this.down("ShiftLeft") || this.down("ShiftRight");
    out.jump = this.enabled && this.jumpPulse;
    this.jumpPulse = false;
    out.camYaw = camYaw;
    out.handbrake = this.down("Space");
    out.brush = this.down("KeyB");
    return out;
  }

  consumeMouse(): { dx: number; dy: number; wheel: number } {
    const r = { dx: this.mouseDX, dy: this.mouseDY, wheel: this.wheel };
    this.mouseDX = this.mouseDY = this.wheel = 0;
    return r;
  }
}
