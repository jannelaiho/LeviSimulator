export const SEND_S = 0.2;
const AT_ONCE_S = 1;
/** how much earlier or later a pose message goes out so that it travels with my own position */
const PAIR_S = 0.05;

/** When the next pose message goes out: every SEND_S on average, and beside a position when one is near. */
export class SendTurn {
  private t = 0;

  add(dt: number): void {
    this.t += dt;
  }

  hurry(): void {
    this.t = AT_ONCE_S;
  }

  take(holdsState: boolean, stateSoon: boolean): boolean {
    if (this.t < AT_ONCE_S && this.t < (holdsState ? SEND_S - PAIR_S : stateSoon ? SEND_S + PAIR_S : SEND_S)) return false;
    // the time a message went out early is waited later: the room refuses more than NPC_RATE a second
    this.t = Math.min(0, this.t - SEND_S);
    return true;
  }
}
