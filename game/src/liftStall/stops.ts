export const REST_S = 75;

interface Stop {
  lift: string;
  left: number;
  age: number;
}

/** The lifts that stand still. One that has just stopped cannot be stopped again until REST_S after it did. */
export class LiftStops {
  private stops: Stop[] = [];
  constructor(private show: (lift: string, stopped: boolean) => void) {}

  begin(lift: string, seconds: number): boolean {
    if (this.known(lift)) return false;
    this.stops.push({ lift, left: seconds, age: 0 });
    this.show(lift, true);
    return true;
  }

  end(lift: string): void {
    for (const q of this.stops) if (q.lift === lift) this.run(q);
  }

  left(lift: string | null): number {
    for (const q of this.stops) if (q.lift === lift) return q.left;
    return 0;
  }

  known(lift: string): boolean {
    for (const q of this.stops) if (q.lift === lift) return true;
    return false;
  }

  tick(dt: number): void {
    for (let i = this.stops.length - 1; i >= 0; i--) {
      const q = this.stops[i];
      q.age += dt;
      if (q.left > 0 && q.left <= dt) this.run(q);
      else if (q.left > 0) q.left -= dt;
      if (q.age >= REST_S) this.stops.splice(i, 1);
    }
  }

  clear(): void {
    for (const q of this.stops) this.run(q);
    this.stops.length = 0;
  }

  private run(q: Stop): void {
    if (q.left > 0) this.show(q.lift, false);
    q.left = 0;
  }
}
