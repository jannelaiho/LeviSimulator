const SECOND_TAP_MS = 400;
const REACH_PX = 48;

type At = { clientX: number; clientY: number };

/** A double tap on × closes the menu with the first tap; the second would land on whatever lay under it. */
export class SecondTap {
  private x = 0;
  private y = 0;
  private until = 0;

  closed(at: At, now: number): void {
    this.x = at.clientX;
    this.y = at.clientY;
    this.until = now + SECOND_TAP_MS;
  }

  eats(at: At, now: number): boolean {
    return now < this.until && Math.hypot(at.clientX - this.x, at.clientY - this.y) <= REACH_PX;
  }
}
