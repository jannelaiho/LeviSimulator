import type { Profiles, StartHow } from "../profiles";
import { leaveBehindLoading } from "../ui/screens";
import type { Run } from "./game";

const KEY = "levisim.start";

export interface Start {
  how: StartHow;
  id: string;
}

/** Jobs, bets, rides and deliveries live in the running page, so only the trip that was just left may go on in it. */
export function needsNewPage(run: Pick<Run, "left">, save: string | null, how: StartHow): boolean {
  return run.left !== null && (how === "fresh" || save !== run.left);
}

/** Not the chosen character's save: an import may have chosen another one during the trip. */
export const playedSave = ({ playing, store }: Pick<Profiles, "playing" | "store">): string => (playing && store.readSave(playing.id)) ?? "";

export function openNewPage(how: StartHow, id: string): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ how, id }));
  } catch {
    return false;
  }
  leaveBehindLoading("Flying to Kittilä…", () => location.reload());
  return true;
}

/** Names the character, because another tab may have changed which one is chosen since. */
export function takeStart(): Start | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Start> | null;
    sessionStorage.removeItem(KEY);
    if (!s || typeof s.id !== "string") return null;
    return s.how === "play" || s.how === "fresh" || s.how === "hotel" || s.how === "fly" ? { how: s.how, id: s.id } : null;
  } catch {
    return null;
  }
}
