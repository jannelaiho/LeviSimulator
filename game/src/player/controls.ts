/** Keyboard + mouse. Turns raw input into SimInput (continuous) and key-press callbacks (commands). */
import { lookDelta } from "../ui/prefs";
import type { SimInput } from "../sim";
import { TOUCH } from "../ui/device"; // (mobile)

export class Controls {
  private keys = new Set<string>();
  private jumpPulse = false;
  /** the Space press now held was given to jumping (armJump); a menu, a blur or cancelJump takes it back */
  private jumpArmed = false;
  /** Space came up while armed: the charged jump goes on the next tick */
  private jumpRelease = false;
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  private on = true;
  /** When false (menus open), movement keys are ignored and a jump being charged is dropped. */
  get enabled(): boolean {
    return this.on;
  }
  set enabled(v: boolean) {
    this.on = v;
    if (!v) this.jumpArmed = false;
  }
  onPress: (code: string, e: KeyboardEvent) => void = () => {};
  onRelease: (code: string) => void = () => {};
  /** Something covers the game (menu, phone, wheel, Help, map): letting go of Space then is not a jump. Checked when
   *  Space comes up, as a menu can open and the key come up before the next frame drops the charge. */
  jumpBlocked: () => boolean = () => false;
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

  /** The Space press now down is for jumping: holding charges, letting go jumps (sim/jumpCharge.ts). Called by the
   *  key handler once nothing else (menu, phone, wheel, minigame, dodge) took the press. */
  armJump(): void {
    this.jumpArmed = this.enabled && this.keys.has("Space");
  }

  /** Swallow the jump the last Space press queued or is charging (Space while guarding = dodge; a touch slid off JUMP). */
  cancelJump(): void {
    this.jumpPulse = false;
    this.dropCharge();
  }

  /** Drop a jump being charged without jumping (a menu, the phone or a wheel came up, the game paused). */
  dropCharge(): void {
    this.jumpArmed = false;
    this.jumpRelease = false;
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
    out.jumpHeld = this.enabled && this.down("Space");
    // a press and its release can both land between two ticks: the press still counts as given to jumping
    out.jumpCharge = this.jumpArmed || this.jumpRelease;
    out.jumpRelease = this.jumpRelease;
    this.jumpRelease = false;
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
