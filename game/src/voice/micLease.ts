/** Remembers whether the microphone is open only for a call, so that it closes with the call. */
export class MicLease {
  private callOnly = false;

  openedForCall(): void {
    this.callOnly = true;
  }

  usedByPlayer(): void {
    this.callOnly = false;
  }

  /** Returns true when the microphone has to close. */
  callEnded(): boolean {
    const close = this.callOnly;
    this.callOnly = false;
    return close;
  }
}
