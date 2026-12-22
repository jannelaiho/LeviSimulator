import type { StartHow } from "../profiles";
import { leaveBehindLoading } from "../ui/screens";
import type { Run } from "./game";

const KEY = "levisim.start";

/** Jobs, bets, rides and deliveries live in the running page, so only the trip that was just left may go on in it. */
export function needsNewPage(run: Pick<Run, "left">, save: string | null, how: StartHow): boolean {
  return run.left !== null && (how === "fresh" || save !== run.left);
}

export function startOnNewPage(how: StartHow): void {
  try {
    sessionStorage.setItem(KEY, how);
  } catch {
    // without storage the new page stops at the title, and the player presses play once more
  }
  leaveBehindLoading("Flying to Kittilä…", () => location.reload());
}

export function takeStart(): StartHow | null {
  try {
    const how = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return how === "play" || how === "fresh" || how === "hotel" ? how : null;
  } catch {
    return null;
  }
}
