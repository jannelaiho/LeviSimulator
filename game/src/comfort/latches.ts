import { prefs } from "../ui/prefs";

const SHIFT = "ShiftLeft";
const JUMP = "Space";
const SAME: Record<string, string> = { ArrowUp: "KeyW", ArrowDown: "KeyS", ArrowLeft: "KeyA", ArrowRight: "KeyD", ShiftRight: SHIFT };
const OPPOSITE: Record<string, string> = { KeyW: "KeyS", KeyS: "KeyW", KeyA: "KeyD", KeyD: "KeyA", [JUMP]: SHIFT, [SHIFT]: JUMP };
/** a crouch the simulation did not take up within this many ticks was no jump */
const NO_JUMP_TICKS = 12;

/** Keys that stay down by themselves with "Key holds" on Toggle: one press starts, the next one or its opposite ends. */
export class Latches {
  private kept = new Set<string>();
  private shiftAlone = false;
  private flight = false;
  private idle = 0;
  /** on skis Space crouches for a jump or grabs the skis */
  skiing = false;

  get flying(): boolean {
    return this.flight && prefs.holdToggle;
  }

  set flying(on: boolean) {
    if (on === this.flight) return;
    this.flight = on;
    this.clear();
  }

  has(code: string): boolean {
    return prefs.holdToggle && this.kept.has(code);
  }

  /** True when this press lets go of a crouch or a grab. */
  press(code: string): boolean {
    if (!prefs.holdToggle) return false;
    const c = SAME[code] ?? code;
    const other = OPPOSITE[c];
    if (this.flight) {
      if (other && !this.kept.delete(c) && !this.kept.delete(other)) this.kept.add(c);
      return false;
    }
    if (c === SHIFT) this.shiftAlone = true;
    else if (!other) this.shiftAlone = false;
    if (c !== JUMP || !this.skiing) return false;
    if (this.kept.delete(JUMP)) return true;
    this.kept.add(JUMP);
    this.idle = 0;
    return false;
  }

  /** Shift with another key or a click is that key's other meaning, not a wish to run. */
  used(): void {
    this.shiftAlone = false;
  }

  release(code: string): void {
    if ((SAME[code] ?? code) !== SHIFT || !this.shiftAlone) return;
    this.shiftAlone = false;
    if (!this.flight && prefs.holdToggle && !this.kept.delete(SHIFT)) this.kept.add(SHIFT);
  }

  /** `busy`: a jump is being charged or the player is in the air */
  tick(busy: boolean): void {
    this.idle = busy ? 0 : this.idle + 1;
    if (!this.flight && (!this.skiing || this.idle > NO_JUMP_TICKS)) this.kept.delete(JUMP);
  }

  letJumpGo(): void {
    if (!this.flight) this.kept.delete(JUMP);
  }

  clear(): void {
    this.kept.clear();
    this.shiftAlone = false;
  }
}
