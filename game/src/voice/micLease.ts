/** Remembers whether the microphone is open only for a call, so that it closes with the call. */
export class MicLease {
  private forCall = false;
  private stale = false;

  /** `open`: it is open already; `asking`: the browser is still asking the player for it. */
  callStarted(open: boolean, asking: boolean): void {
    if (!open && (!asking || this.stale)) this.forCall = true;
    this.stale = false;
  }

  usedByPlayer(): void {
    this.forCall = false;
    this.stale = false;
  }

  /** Returns true when the microphone has to close. */
  callEnded(asking: boolean): boolean {
    if (!this.forCall) return false;
    this.forCall = false;
    this.stale = asking;
    return true;
  }

  get callOnly(): boolean {
    return this.forCall;
  }

  /** The call ended before the player let the browser open the microphone. */
  get unwanted(): boolean {
    return this.stale;
  }
}
