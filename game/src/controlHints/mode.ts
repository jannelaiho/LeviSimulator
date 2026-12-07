/** Select movement hints from simulation state; transient input overrides are handled by the feature. */
import type { SimState } from "../sim";

export type HintMode = "walk" | "walkTired" | "inside" | "ski" | "xc" | "lift";
const SHOW_SECONDS = 6;

export function hintMode(s: SimState, xcEnabled: boolean): HintMode | null {
  const p = s.player;
  if (s.blackout || (s.brawl?.downT ?? 0) > 0 || s.ice?.swim || s.shotski?.run || p.fall || p.liftDrop || p.bench || p.clm || p.pee) return null;
  const happenings = "happenings" in s ? s.happenings : null;
  if (happenings && typeof happenings === "object" && "sled" in happenings && happenings.sled) return null;
  if ((s.interior?.seat ?? -1) >= 0) return null;
  if (p.mode === "lift") return "lift";
  if (p.mode === "walk") return s.stats.energy > 3 ? "walk" : "walkTired";
  if (p.mode === "inside") return "inside";
  if (p.mode !== "ski" || p.butt || !s.stats.hasSkis) return null;
  return xcEnabled && s.stats.xcSkis ? "xc" : "ski";
}

export class HintTimer {
  private mode: HintMode | null = null;
  private until = 0;

  visible(mode: HintMode | null, now: number): boolean {
    if (mode !== this.mode) {
      this.mode = mode;
      this.until = now + SHOW_SECONDS;
    }
    return mode !== null && now < this.until;
  }
}
