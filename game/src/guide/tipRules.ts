const FIRST_S = 120;
const AFTER_ARRIVAL_S = 60;
const GAP_S = 600;
const MAX_TIPS = 3;
const NEWCOMER_NIGHT_GAP_S = 240;
const NEWCOMER_MAX_TIPS = 6;

export const atNight = (h: number): boolean => h >= 18 || h < 6;

export type TipTurn = "none" | "night" | "any";

/** Which tips may come now: a newcomer's nights are short of things to do, so something open at night may come sooner. */
export function tipTurn(newcomer: boolean, night: boolean, sinceTip: number, tips: number): TipTurn {
  if (tips >= (newcomer ? NEWCOMER_MAX_TIPS : MAX_TIPS)) return "none";
  if (sinceTip >= GAP_S) return "any";
  return newcomer && night && sinceTip >= NEWCOMER_NIGHT_GAP_S ? "night" : "none";
}

export interface TipRank {
  /** gone again in a few days */
  passing: boolean;
  /** paid work the player has had a day to find */
  job: boolean;
  night: boolean;
  d: number;
}

export const tipBeats = (a: TipRank, b: TipRank | null): boolean => {
  if (!b) return true;
  if (a.passing !== b.passing) return a.passing;
  if (a.job !== b.job) return a.job;
  return a.night !== b.night ? a.night : a.d < b.d;
};

/** When the tips of the character being played may come. Another character starts afresh, as after a reload. */
export class TipPace {
  private character: object | null = null;
  private playedS = 0;
  private lastTip = -1e9;
  private tips = 0;
  /** the arrival steps were on in this session */
  private newcomer = false;

  play(character: object, dt: number): void {
    if (character !== this.character) {
      this.character = character;
      this.playedS = this.tips = 0;
      this.lastTip = -1e9;
      this.newcomer = false;
    }
    this.playedS += dt;
  }

  arriving(): void {
    this.newcomer = true;
    this.playedS = FIRST_S - AFTER_ARRIVAL_S;
    this.lastTip = -1e9;
    this.tips = 0;
  }

  turn(night: boolean): TipTurn {
    return this.playedS < FIRST_S ? "none" : tipTurn(this.newcomer, night, this.playedS - this.lastTip, this.tips);
  }

  tipped(): void {
    this.lastTip = this.playedS;
    this.tips++;
  }
}
