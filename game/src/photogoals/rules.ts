/**
 * Photo goals, the decisions: which moments a snap caught. Pure, so a unit test can call it; the feature file
 * (photogoals.feature.ts) reads the live weather, camera and players and passes them in.
 * The moments never leave the phone: they only feed local achievements and daily challenges.
 */
export type Moment = "aurora" | "storm" | "bluebird" | "mate";

export const MOMENTS: readonly Moment[] = ["aurora", "storm", "bluebird", "mate"];

/** a friend only counts when close enough to be recognised in the shot */
export const MATE_RANGE = 14;
/** visible aurora (weather.aurora) needed for a northern-lights shot */
export const AURORA_MIN = 0.35;
/** event strength (weather.wxK) at which a blizzard or a bluebird day is really on */
export const WX_MIN = 0.3;

export interface MomentInput {
  indoors: boolean;
  aurora: number;
  wxKind: string | null | undefined;
  wxK: number | undefined;
  /** distances to the other players the camera sees, metres */
  matesInFrame: readonly number[];
}

export function momentsOf(i: MomentInput, out: Moment[] = []): Moment[] {
  out.length = 0;
  if (!i.indoors) {
    if (i.aurora >= AURORA_MIN) out.push("aurora");
    if ((i.wxK ?? 0) >= WX_MIN) {
      if (i.wxKind === "blizzard") out.push("storm");
      else if (i.wxKind === "bluebird") out.push("bluebird");
    }
  }
  for (const d of i.matesInFrame)
    if (d <= MATE_RANGE) {
      out.push("mate");
      break;
    }
  return out;
}
