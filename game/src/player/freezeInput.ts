import type { SimInput } from "../sim/types";

export function freezeInput(i: SimInput): void {
  i.forward = 0;
  i.right = 0;
  i.run = false;
  i.jump = false;
  i.jumpHeld = false;
  i.jumpCharge = false;
  i.jumpRelease = false;
  i.aim = false;
}
