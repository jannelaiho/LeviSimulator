import type { Reached } from "./cue";

interface Lift {
  reached: Reached;
  taken?: () => void;
}

/** Things already picked up in the state that still lie on the ground, until the hand is there. */
export class Lifting {
  private readonly lifts = new Map<string, Lift>();

  /** False when nobody bends: the thing is then in the hand at once. */
  start(key: string, reached: Reached | null, taken?: () => void): boolean {
    if (reached) this.lifts.set(key, { reached, taken });
    else taken?.();
    return !!reached;
  }

  has(key: string): boolean {
    return this.lifts.has(key);
  }

  /** True when something left the ground. */
  step(): boolean {
    if (!this.lifts.size) return false;
    let left = false;
    for (const [key, l] of this.lifts) {
      if (!l.reached()) continue;
      this.lifts.delete(key);
      l.taken?.();
      left = true;
    }
    return left;
  }

  clear(): void {
    this.lifts.clear();
  }
}
