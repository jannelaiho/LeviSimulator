/**
 * (scores) Results that are read off the sim state instead of being reported by the system itself, so the
 * physics files stay untouched: once a frame this looks at SimState and calls reportScore() like any other system.
 * Everything is reported when the activity is OVER (one personal-best toast per run, not one per second of it):
 *
 *   a ski run (downhill skis; over when you stop, crash, take a lift or step out of the bindings):
 *     ski.speed  the fastest speed HELD for half a second on the snow (one spike from a bump, a car or a cliff
 *                doesn't count)
 *     ski.jump   the longest take-off to touchdown (m, along the ground) that you skied away from
 *     ski.trick  the best single clean trick (sim/tricks.ts style points without the combo multiplier: chains can
 *                be kept alive for ever, a single trick can't)
 *   ski.xc       a finished cross-country time trial (sim/xc.ts x.last)
 *   a night (06:00 to 06:00 game time; reported at dawn, or the next time you play):
 *     town.crawl different venues you had a drink in
 *     town.fun   fun earned
 */
import type { SimState } from "../sim";
import type { StyleState } from "../sim/tricks";
import { reportScore } from "./report";
import type { CharScores } from "./store";

const HOLD = 0.5;

export class ScoreWatch {
  private st: SimState | null = null;
  // speed: the last HOLD seconds on the snow
  private q: number[] = [];
  private qt: number[] = [];
  private span = 0;
  private gap = 0;
  // jump
  private wasGround = false;
  private jump: { x: number; z: number; air: number } | null = null;
  private land: { d: number; t: number; crashes: number } | null = null;
  // trick
  private lastT = 0;
  private chain = 0;
  // the run so far
  private run = { on: false, idle: 0, speed: 0, jump: 0, trick: 0, how: "" };
  // xc
  private xcLast: unknown = null;
  // night
  private drinks = 0;
  private fun = 0;

  /** touched = the night totals changed (the caller saves them) */
  update(s: SimState, dt: number, c: CharScores, touched: () => void): void {
    const p = s.player;
    const style = (s as SimState & { style?: StyleState }).style;
    const run = this.run;
    if (s !== this.st) {
      // another trip / character: start from what is there, report nothing
      this.st = s;
      this.clearSpeed();
      this.endRun(false);
      this.jump = this.land = null;
      this.wasGround = false;
      this.lastT = style?.lastT ?? 0;
      this.chain = style?.chain ?? 0;
      this.xcLast = s.xc?.last ?? null;
      this.drinks = s.record.drinks;
      this.fun = s.stats.fun;
    }
    const skiing = p.mode === "ski" && s.stats.hasSkis && !s.stats.xcSkis && !p.butt && !s.interior;

    // ---- top speed
    if (skiing && p.grounded) {
      this.gap = 0;
      this.q.push(p.speed);
      this.qt.push(dt);
      this.span += dt;
      while (this.q.length > 1 && this.span - this.qt[0] >= HOLD) {
        this.span -= this.qt.shift()!;
        this.q.shift();
      }
      if (this.span >= HOLD * 0.9) {
        let m = Infinity;
        for (const v of this.q) if (v < m) m = v;
        if (m > run.speed) run.speed = m;
      }
    } else {
      this.gap += dt;
      if (!skiing || this.gap > 0.35) this.clearSpeed();
    }

    // ---- jump
    if (skiing) {
      if (this.jump) {
        if (p.grounded) {
          const d = Math.hypot(p.x - this.jump.x, p.z - this.jump.z);
          if (this.jump.air >= 0.3 && d <= this.jump.air * 70) this.land = { d, t: 0.4, crashes: s.record.crashes };
          this.jump = null;
        } else this.jump.air += dt;
      } else if (!p.grounded && this.wasGround) this.jump = { x: p.x, z: p.z, air: 0 };
      this.wasGround = p.grounded;
    } else {
      this.jump = null;
      this.wasGround = false;
    }
    if (this.land) {
      if (!skiing || s.record.crashes !== this.land.crashes)
        this.land = null; // that was a crash, not a landing
      else if ((this.land.t -= dt) <= 0) {
        if (this.land.d > run.jump) run.jump = this.land.d;
        this.land = null;
      }
    }

    // ---- one trick
    if (style && style.lastT !== this.lastT) {
      const pts = style.combo > 1 ? style.chain - this.chain : style.chain;
      const base = Math.round(pts / Math.min(4, 1 + 0.5 * (style.combo - 1)));
      if (skiing && base > run.trick) {
        run.trick = base;
        run.how = s.stats.intox > 50 ? "well refreshed" : "";
      }
      this.lastT = style.lastT;
    }
    this.chain = style?.chain ?? 0;

    // ---- the run is over: stopped, crashed, on a lift, skis off
    if (skiing) {
      run.on = true;
      run.idle = p.speed > 2 || !p.grounded ? 0 : run.idle + dt;
    } else if (run.on) run.idle += dt;
    if (run.on && run.idle > (skiing ? 2.5 : 1.2) && !this.jump && !this.land) this.endRun(true);

    // ---- cross-country time trial
    const xl = s.xc?.last ?? null;
    if (xl !== this.xcLast) {
      this.xcLast = xl;
      if (xl && xl.t > 0) reportScore("ski.xc", xl.t, xl.pappa === true ? "beat Pappa Pertti" : xl.pappa === false ? "behind Pappa Pertti" : "time trial");
    }

    // ---- the night: bars and fun, 06:00 to 06:00, weighed at dawn
    const g = Math.floor((s.time - 360) / 1440);
    let n = c.night;
    if (!n || n.g !== g) {
      if (n && g > n.g) {
        if (n.bars.length) reportScore("town.crawl", n.bars.length, n.bars.length >= 8 ? "and still standing" : "");
        if (n.fun > 0) reportScore("town.fun", Math.round(n.fun));
      }
      n = c.night = { g, fun: 0, bars: [] };
      touched();
    }
    if (s.record.drinks > this.drinks) {
      const venue = s.interior ? s.interior.id.split(":")[0] : p.mode === "inside" ? p.venueId : null;
      if (venue && !n.bars.includes(venue)) {
        n.bars.push(venue);
        touched();
      }
    }
    this.drinks = s.record.drinks;
    const df = s.stats.fun - this.fun;
    this.fun = s.stats.fun;
    if (df > 0 && df < 250) {
      n.fun += df;
      touched();
    }
  }

  private endRun(report: boolean): void {
    const r = this.run;
    if (report) {
      if (r.speed > 0) reportScore("ski.speed", r.speed * 3.6);
      if (r.jump > 0) reportScore("ski.jump", r.jump);
      if (r.trick > 0) reportScore("ski.trick", r.trick, r.how);
    }
    r.on = false;
    r.idle = r.speed = r.jump = r.trick = 0;
    r.how = "";
  }

  private clearSpeed(): void {
    this.q.length = this.qt.length = 0;
    this.span = 0;
  }
}
