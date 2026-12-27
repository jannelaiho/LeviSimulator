import type { Profiles, StartHow } from "../profiles";
import { leaveBehindLoading } from "../ui/screens";
import type { Run } from "./game";

const KEY = "levisim.start";

export interface Start {
  how: StartHow;
  id: string;
  /** The arrival film of this start was shown in the page before. */
  filmSeen?: boolean;
}

/** Jobs, bets, rides and deliveries live in the running page, so only the trip that was just left may go on in it. */
export function needsNewPage(run: Pick<Run, "left">, save: string | null, how: StartHow): boolean {
  return run.left !== null && (how === "fresh" || save !== run.left);
}

/** Not the chosen character's save: an import may have chosen another one during the trip. */
export const playedSave = ({ playing, store }: Pick<Profiles, "playing" | "store">): string => (playing && store.readSave(playing.id)) ?? "";

export function openNewPage(how: StartHow, id: string, filmSeen = false): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ how, id, filmSeen }));
  } catch {
    return false;
  }
  leaveBehindLoading("Flying to Kittilä…", () => location.reload());
  return true;
}

/** By itself only once, after that when `asked`, and never away from a character that lives in this page alone. */
export const mayOpenAgain = ({ store }: Pick<Profiles, "store">, asked: boolean): boolean =>
  (asked || (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "navigate") &&
  !!store.active &&
  store.isStored(store.active.id);

const ANSWER_MS = 10_000;

/** A script that failed comes only with a new page: Safari remembers the failure, and a release takes the old files away. */
export async function openPageAgain(how: StartHow, id: string, filmSeen: boolean): Promise<boolean> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_MS);
  const page = await fetch(location.href, { cache: "no-store", signal: stop.signal }).catch((e) => (console.warn("[trip] the page did not answer", e), null));
  clearTimeout(timer);
  return !!page?.ok && openNewPage(how, id, filmSeen);
}

/** Names the character, because another tab may have changed which one is chosen since. */
export function takeStart(): Start | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Start> | null;
    sessionStorage.removeItem(KEY);
    if (!s || typeof s.id !== "string") return null;
    return s.how === "play" || s.how === "fresh" || s.how === "hotel" || s.how === "fly" ? { how: s.how, id: s.id, filmSeen: s.filmSeen === true } : null;
  } catch {
    return null;
  }
}
