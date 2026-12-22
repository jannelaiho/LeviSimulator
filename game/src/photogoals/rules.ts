export type Moment = "aurora" | "storm" | "bluebird" | "mate" | "bear" | "steam" | "sunrise";
// "steam" (a snap just after climbing out of the avanto) is added by src/avanto, which knows when that was
// "sunrise" is added by src/firstSunrise

export const MATE_RANGE = 14;
export const BEAR_RANGE = 55;
export const AURORA_MIN = 0.35;
export const WX_MIN = 0.3;

export interface MomentInput {
  indoors: boolean;
  aurora: number;
  wxKind: string | null | undefined;
  wxK: number | undefined;
  matesInFrame: readonly number[];
  bearsInFrame?: readonly number[];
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
  for (const d of i.bearsInFrame ?? [])
    if (d <= BEAR_RANGE) {
      out.push("bear");
      break;
    }
  return out;
}
