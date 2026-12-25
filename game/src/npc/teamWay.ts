import { dist2 } from "../sim/dist";

const MAX_POINTS = 48;

/** The strip of road that a runaway team is on and about to run, as points one after the other: cars and walkers let it by. */
export class TeamWay {
  private readonly at = new Float64Array(MAX_POINTS * 2);
  private n = 0;
  /** From the last `near`: which way is straight out of the strip there, and which way it runs. */
  readonly out = { x: 0, z: 0, alongX: 0, alongZ: 0 };

  get empty(): boolean {
    return this.n < 2;
  }

  clear(): void {
    this.n = 0;
  }

  add(x: number, z: number): void {
    if (this.n >= MAX_POINTS) return;
    this.at[this.n * 2] = x;
    this.at[this.n * 2 + 1] = z;
    this.n++;
  }

  /** Metres from (x, z) to the middle of the strip, Infinity from `reach` on. */
  near(x: number, z: number, reach: number): number {
    const { at, out } = this;
    let best = reach;
    for (let i = 1; i < this.n; i++) {
      const ax = at[i * 2 - 2],
        az = at[i * 2 - 1],
        dx = at[i * 2] - ax,
        dz = at[i * 2 + 1] - az;
      const long = dist2(dx, dz);
      if (long < 1e-6 || Math.abs(x - ax) > reach + long || Math.abs(z - az) > reach + long) continue;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (long * long)));
      const ox = x - ax - dx * u,
        oz = z - az - dz * u,
        away = dist2(ox, oz);
      if (away >= best) continue;
      best = away;
      out.alongX = dx / long;
      out.alongZ = dz / long;
      out.x = away > 1e-3 ? ox / away : -out.alongZ;
      out.z = away > 1e-3 ? oz / away : out.alongX;
    }
    return best < reach ? best : Infinity;
  }
}
