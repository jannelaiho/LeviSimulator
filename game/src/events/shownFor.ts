export const RESULT_SHOWN_S = 8;

/** When a list of results is on the screen: for a while when it is new, and again each time the player comes back to its place. */
export class ShownFor {
  private key: string | null = null;
  private here = false;
  private since = 0;

  constructor(
    private readonly nearM: number,
    private readonly awayM: number,
  ) {}

  /** `key` names the result (null: there is none), `away` is how far its place is in metres; `now` in real seconds. */
  shows(now: number, key: string | null, away: number): boolean {
    const near = away < (this.here ? this.awayM : this.nearM);
    if (key !== this.key || (near && !this.here)) this.since = now;
    this.key = key;
    this.here = near;
    return key !== null && now - this.since < RESULT_SHOWN_S;
  }
}
