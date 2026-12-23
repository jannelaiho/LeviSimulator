const HOLDS = 5.5;
const PER_S = 2.9;
/** Messages that catching up with the room leaves free, so that what the player does now still goes out. */
const KEPT_FOR_PLAYER = 2.5;

/** Keeps this player's quest messages, of all features together, under what the server takes. */
export class QuestAllowance {
  private left = HOLDS;
  private at: number | null = null;

  take(nowMs: number, catchingUp = false): boolean {
    if (this.at !== null) this.left = Math.min(HOLDS, this.left + ((nowMs - this.at) / 1000) * PER_S);
    this.at = nowMs;
    if (this.left < 1 + (catchingUp ? KEPT_FOR_PLAYER : 0)) return false;
    this.left -= 1;
    return true;
  }
}
