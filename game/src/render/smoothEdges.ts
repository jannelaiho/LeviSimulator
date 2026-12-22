import { MIN_GFX_KEY } from "../ui/device";
import type { Tier } from "./quality";

const TROUBLE_KEY = "levisim.gfx.smooth.trouble";
const RUNNING_KEY = "levisim.gfx.smooth.running";

function isSet(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function mark(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // storage blocked: nothing can be remembered between visits
  }
}

export function smoothEdgesAtBoot(touch: boolean, tier: Tier): boolean {
  if (!touch) return true;
  if (isSet(RUNNING_KEY)) {
    mark(RUNNING_KEY, false);
    rememberSmoothTrouble();
  }
  return tier === "low" && !isSet(TROUBLE_KEY) && !isSet(MIN_GFX_KEY);
}

export function rememberSmoothTrouble(): void {
  mark(TROUBLE_KEY, true);
}

export function forgetSmoothTrouble(): void {
  mark(TROUBLE_KEY, false);
}

/** iOS kills a page that runs out of memory without any event, so a mark still set at the next boot means it died on screen. */
export function watchSmoothRun(): void {
  const update = () => mark(RUNNING_KEY, !document.hidden);
  update();
  document.addEventListener("visibilitychange", update);
  addEventListener("pagehide", () => mark(RUNNING_KEY, false));
  addEventListener("pageshow", update);
}
