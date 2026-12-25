import { turnedTo } from "../math";
import type { Places } from "./places";
import { RAMP_H, rampH } from "./rules";

export interface AirPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  act: "ski" | "cheer" | "walk";
}

const IN_RUN_M = 50;
const LIP_SPEED = 14;
const LIP_RISE = Math.min(13, 2.8 + 0.62 * LIP_SPEED);
const HALF_GRAVITY = 4.9;
const BRAKING = 2.4;
const RUN_OUT_M = LIP_SPEED ** 2 / (2 * BRAKING);
/** A spinning rider faces forward again this far through the flight. */
const SPIN_DONE = 0.85;

const CHEER_S = 4;
const WALK_MPS = 1.3;
const ASIDE_M = 8;
const TURN_S = 1.2;

/** Seconds from the start to the lip. */
export const AIR_LIP_T = (2 * IN_RUN_M) / LIP_SPEED;
/** Seconds from one rider's start to the next: all five jump while the contest is on. */
export const AIR_EVERY = 36;

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/** The way of the computer's Big Air riders: down to the kicker, straight through the air, over to the piste's line while they brake, and on foot out of the next one's way. */
export class AirRider {
  /** Seconds from the lip to the snow. */
  readonly flight: number;
  private readonly down: readonly [number, number];
  private readonly end: number[];

  constructor(
    private readonly kicker: Pick<Places["kicker"], "path" | "s" | "lip" | "dir">,
    private readonly heightAt: (x: number, z: number) => number,
  ) {
    const { path, s, lip, dir } = kicker;
    this.flight = this.landing();
    const way = LIP_SPEED * this.flight;
    this.down = [lip[0] + dir[0] * way, lip[1] + dir[1] * way];
    this.end = path.at(Math.min(path.total - 1, s + way + RUN_OUT_M));
  }

  private air(t: number): number {
    const { lip } = this.kicker;
    return this.heightAt(lip[0], lip[1]) + RAMP_H + LIP_RISE * t - HALF_GRAVITY * t * t;
  }

  private landing(): number {
    const { lip, dir } = this.kicker;
    const over = (t: number) => this.air(t) - this.heightAt(lip[0] + dir[0] * LIP_SPEED * t, lip[1] + dir[1] * LIP_SPEED * t);
    let low = 0.2,
      high = low;
    while (high < 5 && over(high) > 0) {
      low = high;
      high += 0.05;
    }
    for (let i = 0; i < 12; i++) {
      const t = (low + high) / 2;
      if (over(t) > 0) low = t;
      else high = t;
    }
    return high;
  }

  /** Where a rider is `t` seconds after the start; `spin` is in half turns. */
  at(t: number, spin: number, out: AirPlace): AirPlace {
    const { lip, dir } = this.kicker;
    const aloft = t - AIR_LIP_T;
    out.yaw = Math.atan2(-dir[0], -dir[1]);
    out.speed = LIP_SPEED;
    out.act = "ski";
    if (aloft >= this.flight) return this.runOut(aloft - this.flight, out);
    const past = aloft < 0 ? (LIP_SPEED * t * t) / (2 * AIR_LIP_T) - IN_RUN_M : LIP_SPEED * aloft;
    out.x = lip[0] + dir[0] * past;
    out.z = lip[1] + dir[1] * past;
    if (aloft < 0) out.y = this.heightAt(out.x, out.z) + rampH(past);
    else {
      out.y = this.air(aloft);
      out.yaw += spin * Math.PI * Math.min(1, aloft / (this.flight * SPIN_DONE));
    }
    return out;
  }

  private runOut(t: number, out: AirPlace): AirPlace {
    const [dx, dz] = this.kicker.dir;
    const [x0, z0] = this.down;
    const [x1, z1, ex, ez] = this.end;
    out.speed = Math.max(0, LIP_SPEED - BRAKING * t);
    const u = 1 - (out.speed / LIP_SPEED) ** 2;
    // a cubic Bézier curve that leaves the landing at the speed and heading of the flight
    const arm = RUN_OUT_M / 3;
    const ax = lerp(x0, x0 + dx * arm, u),
      az = lerp(z0, z0 + dz * arm, u);
    const bx = lerp(x0 + dx * arm, x1 - ex * arm, u),
      bz = lerp(z0 + dz * arm, z1 - ez * arm, u);
    const cx = lerp(x1 - ex * arm, x1, u),
      cz = lerp(z1 - ez * arm, z1, u);
    const px = lerp(ax, bx, u),
      pz = lerp(az, bz, u);
    const qx = lerp(bx, cx, u),
      qz = lerp(bz, cz, u);
    out.x = lerp(px, qx, u);
    out.z = lerp(pz, qz, u);
    out.yaw = Math.atan2(px - qx, pz - qz);
    if (out.speed === 0) this.stepAside(t - LIP_SPEED / BRAKING, out);
    out.y = this.heightAt(out.x, out.z);
    return out;
  }

  /** To the side without spectators; there they face the piste, as whoever leaves turns round first. */
  private stepAside(t: number, out: AirPlace): void {
    const [, , ex, ez] = this.end;
    const gone = Math.max(0, t - CHEER_S);
    const there = ASIDE_M / WALK_MPS;
    const way = Math.min(there, gone) * WALK_MPS;
    const aside = Math.atan2(ez, -ex);
    out.x -= ez * way;
    out.z += ex * way;
    out.yaw = gone < there ? turnedTo(out.yaw, aside, gone / TURN_S) : turnedTo(aside, aside + Math.PI, (gone - there) / TURN_S);
    if (gone === 0 || gone >= there) out.act = "cheer";
    else {
      out.act = "walk";
      out.speed = WALK_MPS;
    }
  }
}
