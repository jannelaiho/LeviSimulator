import { KeepGoing } from "../comfort/keepGoing";
import { lookDelta } from "../ui/prefs";
import type { SimInput } from "../sim";
import { TOUCH } from "../ui/device";
import { pressesControl } from "../ui/panelKeys";
import { takenByBrowser, typesIntoField } from "../ui/typing";

export class Controls {
  private keys = new Set<string>();
  private onward = new KeepGoing();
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
    if (v) return;
    this.jumpArmed = false;
    this.onward.stop();
  }
  arrowLook = false;
  onPress: (code: string, e: KeyboardEvent) => void = () => {};
  onRelease: (code: string) => void = () => {};
  onLost: () => void = () => {};
  jumpBlocked: () => boolean = () => false;
  onMouse: (button: number, e: MouseEvent) => void = () => {};
  stick: { x: number; y: number; run: boolean } | null = null;
  private touchLock = false;

  escAt = -Infinity;
  /** true while a blur event sent by the game itself, not by the window, is handled */
  lettingGo = false;

  constructor(private canvas: HTMLCanvasElement) {
    // first of all key listeners, so a game that keeps Esc for itself cannot hide it
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.code === "Escape") this.escAt = performance.now();
        if (takenByBrowser(e, this.locked)) e.preventDefault();
      },
      true,
    );
    // Firefox opens the menu bar when Alt comes up
    window.addEventListener("keyup", (e) => takenByBrowser(e, this.locked) && e.preventDefault(), true);
    window.addEventListener("keydown", (e) => {
      if (typesIntoField(e) || pressesControl(e)) return;
      // macOS sends no keyup while Cmd is down, so a key held there would stay down for good
      if (e.metaKey) {
        if (this.keys.size) {
          this.lettingGo = true;
          window.dispatchEvent(new Event("blur"));
          this.lettingGo = false;
        }
        return;
      }
      // Tab must never reach the browser (it moves focus to the address bar), repeats included
      if (e.code === "Space" || e.code === "Tab") e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "Space") {
        this.jumpArmed = false;
        if (this.enabled) this.jumpPulse = true;
      }
      // Ctrl+R, Ctrl+C and the like are the browser's
      if (e.ctrlKey) return;
      if (this.enabled && !(this.arrowLook && e.code.startsWith("Arrow"))) this.onward.press(e.code);
      this.onPress(e.code, e);
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
      if (e.code === "Space" && this.jumpArmed && this.enabled && !this.jumpBlocked()) this.jumpRelease = true;
      if (e.code === "Space") this.jumpArmed = false;
      this.onRelease(e.code);
    });
    window.addEventListener("blur", () => this.lose());
    document.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement === this.canvas) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    canvas.addEventListener("mousedown", (e) => {
      if (this.locked && this.enabled) this.onMouse(e.button, e);
    });
    // a lock request granted after an overlay opened is handed straight back
    document.addEventListener("pointerlockchange", () => {
      if (document.pointerLockElement === this.canvas && !this.wantLock) this.unlock();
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

  private lose(): void {
    this.onward.stop();
    if (!this.keys.size) return;
    this.keys.clear();
    this.jumpArmed = false;
    this.onLost();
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

  unlockAskedAt = -Infinity;

  unlock(): void {
    this.wantLock = false;
    this.unlockAskedAt = performance.now();
    if (TOUCH) return void (this.touchLock = false);
    if (typeof this.canvas.requestPointerLock !== "function") return void (this.touchLock = false);
    if (this.locked) document.exitPointerLock?.();
  }

  stopGoing(): void {
    this.onward.stop();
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

  held(code: string): boolean {
    return this.keys.has(code);
  }

  down(code: string): boolean {
    return this.enabled && this.keys.has(code);
  }

  sample(camYaw: number, out: SimInput): SimInput {
    const ar = !this.arrowLook;
    out.forward = (this.onward.on || this.down("KeyW") || (ar && this.down("ArrowUp")) ? 1 : 0) - (this.down("KeyS") || (ar && this.down("ArrowDown")) ? 1 : 0);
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
