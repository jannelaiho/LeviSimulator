const COUNT_MS = 500;

/** A whole number that runs to its new value, quick at first, instead of jumping there. */
export class CountTo {
  private from = NaN;
  private to = NaN;
  private at = 0;

  value(target: number, now: number, atOnce: boolean): number {
    if (atOnce || Number.isNaN(this.to)) this.from = this.to = target;
    else if (target !== this.to) {
      this.from = this.shown(now);
      this.to = target;
      this.at = now;
    }
    return this.shown(now);
  }

  private shown(now: number): number {
    const left = 1 - (now - this.at) / COUNT_MS;
    return left <= 0 ? this.to : Math.round(this.to + (this.from - this.to) * left * left);
  }
}

const READ_MS = 125;

/** Holds a running number for a moment, so that it can be read. A start and a stop show at once. */
export class Readable {
  private shown = 0;
  private at = 0;

  value(n: number, now: number): number {
    if (n === 0 || this.shown === 0 || now - this.at >= READ_MS) {
      this.shown = n;
      this.at = now;
    }
    return this.shown;
  }
}
