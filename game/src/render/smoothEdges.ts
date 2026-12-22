import { MIN_GFX_KEY } from "../ui/device";
import { diedOnScreen, isSet, mark, watchRun } from "./crashLog";
import type { Tier } from "./quality";

const TROUBLE_KEY = "levisim.gfx.smooth.trouble";
const RUNNING_KEY = "levisim.gfx.smooth.running";

export function smoothEdgesAtBoot(touch: boolean, tier: Tier): boolean {
  if (!touch) return true;
  if (diedOnScreen(RUNNING_KEY)) rememberSmoothTrouble();
  return tier === "low" && !isSet(TROUBLE_KEY) && !isSet(MIN_GFX_KEY);
}

export function rememberSmoothTrouble(): void {
  mark(TROUBLE_KEY, true);
}

export function forgetSmoothTrouble(): void {
  mark(TROUBLE_KEY, false);
}

export const watchSmoothRun = (): void => watchRun(RUNNING_KEY);
