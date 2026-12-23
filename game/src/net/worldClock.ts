import { TIME_SCALE } from "../sim/state";
import type { SimState } from "../sim";
import { turnClockBack } from "./clockBack";
import { worldMinutes } from "./worldMinutes";

export { WORLD_EPOCH_MIN, worldMinutes } from "./worldMinutes";

const MAX_BACK = 60;
const SKY_TAU = 1.2;

let shift = 0;
/** Game minutes between this player's clock and the room's, in whole days: an event made by hand is named and seeded by it. */
export const worldShift = (): number => shift;

const wrap = (m: number, span: number) => ((m % span) + span) % span;

export class WorldClock {
  debugOffsetMs = 0;
  readonly timeScale = TIME_SCALE;
  private skyLag = 0;
  private shared = false;
  private trip: SimState | null = null;
  dayShift = 0;

  world(serverNow: number, online: boolean): number | null {
    if (!online) return null;
    if (Math.abs(serverNow - Date.now()) > 6 * 3600_000) return null;
    return worldMinutes(serverNow + this.debugOffsetMs);
  }

  /**
   * `wanted`: the player has not chosen to play alone. Until the connection is back the trip then stays on the room's day and
   * its clock stays shared, so no sleep can skip hours that the room would take back.
   */
  sync(s: SimState, serverNow: number, online: boolean, wanted = online): void {
    const w = this.world(serverNow, online);
    if (w === null) {
      this.shared = false;
      if (wanted && s === this.trip) return;
      this.trip = null;
      s.clockShared = false;
      this.dayShift = shift = 0;
      return;
    }
    let d = wrap(w, 1440) - wrap(s.time, 1440);
    d = wrap(d, 1440);
    if (d > 1440 - MAX_BACK) d -= 1440;
    else if (
      !this.shared &&
      d > 0 &&
      Math.floor((s.time + d) / 1440) !== Math.floor(s.time / 1440) &&
      Math.floor((s.time + d - 1440) / 1440) === Math.floor(s.time / 1440)
    )
      d -= 1440;
    if (Math.abs(d) > 1 / 60) {
      if (!this.shared || Math.abs(d) > 1) {
        let lag = -d / 60;
        lag = wrap(lag + 12, 24) - 12;
        this.skyLag += lag;
      }
      if (d < -1) turnClockBack(s, -d);
      else s.time += d;
    }
    s.clockShared = true;
    this.shared = true;
    this.trip = s;
    this.dayShift = Math.round((w - s.time) / 1440);
    shift = this.dayShift * 1440;
  }

  skyHour(hour: number, dt: number): number {
    if (this.skyLag !== 0) {
      this.skyLag *= Math.exp(-dt / SKY_TAU);
      if (Math.abs(this.skyLag) < 1e-3) this.skyLag = 0;
    }
    return wrap(hour + this.skyLag, 24);
  }
}
