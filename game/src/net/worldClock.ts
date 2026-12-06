/**
 * (clock) Shared world clock for online play.
 *
 * Everyone online is on the same time of day. Nothing is stored on the server: the world time is a fixed formula
 * of the server clock (RemotePlayers.serverNow, seeded from Welcome.t and every state batch):
 *
 *   world game-minutes = serverMs / 1000 * TIME_SCALE + WORLD_EPOCH_MIN      (1 game minute per real second,
 *                                                                             so a game day is 24 real minutes)
 *
 * The character keeps its own s.time (trip progress: "Day N", quests, bans…). Online, s.time is locked to the
 * world's time of day: on connect it moves to the matching minute of the same trip day if there is one, else
 * forward to the next one (small drifts step back by at most MAX_BACK minutes), then follows it every frame. Because s.time keeps
 * running with the world, the character's day counter ticks over when the world passes midnight. Every skip
 * (sleep, blackout, dancing, taxi…) is a no-op online (sim/state.ts skipTime, s.clockShared).
 *
 * The sky / lighting hour blends over a few seconds after a jump (skyHour) so nothing pops.
 * Offline (no socket) nothing changes: s.clockShared = false, skips and sleep-to-09:00 as before.
 */
import { TIME_SCALE } from "../sim/state";
import type { SimState } from "../sim";

/** World time at serverMs = 0 (minutes). Any constant works; every client uses the same one. */
export const WORLD_EPOCH_MIN = 11 * 60;
/** Biggest backwards correction (game minutes) before we go forward a day instead. */
const MAX_BACK = 60;
/** Sky blend time constant (s). */
const SKY_TAU = 1.2;

export const worldMinutes = (serverMs: number) => (serverMs / 1000) * TIME_SCALE + WORLD_EPOCH_MIN;
const wrap = (m: number, span: number) => ((m % span) + span) % span;

export class WorldClock {
  /** debug: fast-forward the world (ms added to the server clock), see window.__leviClock */
  debugOffsetMs = 0;
  /** hours the sky still lags behind s.time (eases to 0) */
  private skyLag = 0;
  private shared = false;
  /**
   * World day − this character's trip day (whole days; 0 offline). Shared world happenings (events/rules.ts plan,
   * fields, winners) are seeded from trip day + dayShift = the world day, so they match for everyone online.
   */
  dayShift = 0;

  /** Current world minutes, or null when we have no usable server clock. */
  world(serverNow: number, online: boolean): number | null {
    if (!online) return null;
    // until a server sample arrives serverNow is performance.now()-based: refuse it (Welcome.t seeds it on join)
    if (Math.abs(serverNow - Date.now()) > 6 * 3600_000) return null;
    return worldMinutes(serverNow + this.debugOffsetMs);
  }

  /** Call every frame before the sim steps. Locks s.time to the world's time of day while online. */
  sync(s: SimState, serverNow: number, online: boolean): void {
    const w = this.world(serverNow, online);
    if (w === null) {
      s.clockShared = false;
      this.shared = false; // offline: keep going from the current time
      this.dayShift = 0; // offline: the trip day seeds the happenings (solo play unchanged)
      return;
    }
    let d = wrap(w, 1440) - wrap(s.time, 1440);
    d = wrap(d, 1440); // forward distance 0..1440
    if (d > 1440 - MAX_BACK)
      d -= 1440; // a little behind: step back instead of skipping a day
    // on connect: if going forward would roll the trip over to the next day but stepping back stays on the same
    // day, step back (a fresh Day 1 11:00 joining a 07:00 world stays Day 1). Timers set in the skipped-back hours
    // (bans, respawns) just last a bit longer.
    else if (
      !this.shared &&
      d > 0 &&
      Math.floor((s.time + d) / 1440) !== Math.floor(s.time / 1440) &&
      Math.floor((s.time + d - 1440) / 1440) === Math.floor(s.time / 1440)
    )
      d -= 1440;
    if (Math.abs(d) > 1 / 60) {
      if (!this.shared || Math.abs(d) > 1) {
        // a real jump (connect, pause, a skip we missed): blend the sky along the short way round
        let lag = -d / 60;
        lag = wrap(lag + 12, 24) - 12;
        this.skyLag += lag;
      }
      s.time += d;
    }
    s.clockShared = true;
    this.shared = true;
    this.dayShift = Math.round((w - s.time) / 1440);
  }

  /** Hour for the sky / lighting: hourOfDay, eased after jumps. */
  skyHour(hour: number, dt: number): number {
    if (this.skyLag !== 0) {
      this.skyLag *= Math.exp(-dt / SKY_TAU);
      if (Math.abs(this.skyLag) < 1e-3) this.skyLag = 0;
    }
    return wrap(hour + this.skyLag, 24);
  }
}
