/**
 * (scores) Results that are read off the sim state instead of being reported by the system itself, so the
 * physics files stay untouched: once a frame this looks at SimState and calls reportScore() like any other system.
 *
 *   ski.speed    downhill skis, on the snow: the fastest speed HELD for half a second in a run (one spike from a
 *                bump, a car or a cliff doesn't count); reported when you come off that speed
 *   ski.jump     take-off to touchdown on downhill skis (m, along the ground), only if you ski on after landing
 *   ski.trick    points of one clean trick on skis (sim/tricks.ts style points without the combo multiplier:
 *                chains can be kept alive for ever, a single trick can't)
 *   ski.xc       a finished cross-country time trial (sim/xc.ts x.last)
 *   town.crawl   different venues you had a drink in during one night (06:00 to 06:00 game time)
 *   town.fun     fun earned in that same night
 */
import type { SimState } from "../sim";
import type { StyleState } from "../sim/tricks";
import { reportScore } from "./report";
import type { CharScores } from "./store";

const HOLD = 0.5;
const FUN_STEP = 25;
const FUN_GAP = 60;

export class ScoreWatch {
  private st: SimState | null = null;
  // speed: the last HOLD seconds on the snow
  private q: number[] = [];
  private qt: number[] = [];
  private span = 0;
  private gap = 0;
  private peak = 0;
  // jump
  private wasGround = false;
  private jump: { x: number; z: number; air: number } | null = null;
  private land: { d: number; t: number; crashes: number } | null = null;
  // trick
  private lastT = 0;
  private chain = 0;
  // xc
  private xcLast: unknown = null;
  // night
  private drinks = 0;
  private fun = 0;
  private funT = 0;

  /** touched = the night totals changed (the caller saves them) */
  update(s: SimState, dt: number, c: CharScores, touched: () => void): void {
    const p = s.player;
    const style = (s as SimState & { style?: StyleState }).style;
    if (s !== this.st) {
      // another trip / character: start from what is there, report nothing
      this.st = s;
      this.clearSpeed();
      this.peak = 0;
      this.jump = this.land = null;
      this.wasGround = false;
      this.lastT = style?.lastT ?? 0;
      this.chain = style?.chain ?? 0;
      this.xcLast = s.xc?.last ?? null;
      this.drinks = s.record.drinks;
      this.fun = s.stats.fun;
      this.funT = 0;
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
        if (m > this.peak) this.peak = m;
      }
    } else {
      this.gap += dt;
      if (!skiing || this.gap > 0.35) this.clearSpeed();
    }
    if (this.peak > 0 && (!skiing || p.speed < this.peak * 0.8)) {
      reportScore("ski.speed", this.peak * 3.6);
      this.peak = 0;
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
      if (!skiing || s.record.crashes !== this.land.crashes) this.land = null; // that was a crash, not a landing
      else if ((this.land.t -= dt) <= 0) {
        reportScore("ski.jump", this.land.d);
        this.land = null;
      }
    }

    // ---- one trick
    if (style && style.lastT !== this.lastT) {
      const pts = style.combo > 1 ? style.chain - this.chain : style.chain;
      const mult = Math.min(4, 1 + 0.5 * (style.combo - 1));
      if (skiing && pts > 0) reportScore("ski.trick", Math.round(pts / mult), style.combo > 1 ? `combo of ${style.combo}` : s.stats.intox > 50 ? "well refreshed" : "");
      this.lastT = style.lastT;
    }
    this.chain = style?.chain ?? 0;

    // ---- cross-country time trial
    const xl = s.xc?.last ?? null;
    if (xl !== this.xcLast) {
      this.xcLast = xl;
      if (xl && xl.t > 0) reportScore("ski.xc", xl.t, xl.pappa === true ? "beat Pappa Pertti" : xl.pappa === false ? "behind Pappa Pertti" : "time trial");
    }

    // ---- the night: bars and fun, 06:00 to 06:00
    const g = Math.floor((s.time - 360) / 1440);
    let n = c.night;
    if (!n || n.g !== g) {
      if (n && g === n.g + 1 && n.fun > n.told) reportScore("town.fun", Math.round(n.fun)); // the night's final score
      n = c.night = { g, fun: 0, bars: [], told: 0 };
      this.funT = 0;
      touched();
    }
    if (s.record.drinks > this.drinks) {
      const venue = s.interior ? s.interior.id.split(":")[0] : p.mode === "inside" ? p.venueId : null;
      if (venue && !n.bars.includes(venue)) {
        n.bars.push(venue);
        touched();
        reportScore("town.crawl", n.bars.length, n.bars.length >= 8 ? "and still standing" : "");
      }
    }
    this.drinks = s.record.drinks;
    const df = s.stats.fun - this.fun;
    this.fun = s.stats.fun;
    if (df > 0 && df < 250) {
      n.fun += df;
      touched();
    }
    this.funT += dt;
    if (n.fun >= n.told + FUN_STEP && this.funT >= FUN_GAP) {
      this.funT = 0;
      n.told = n.fun;
      reportScore("town.fun", Math.round(n.fun));
    }
  }

  private clearSpeed(): void {
    this.q.length = this.qt.length = 0;
    this.span = 0;
  }
}
