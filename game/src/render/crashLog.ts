import { dropNote, readNote, writeNote } from "../deviceNote";

export const LOST_KEY = "levisim.gfx.lost";
const WINDOW_MS = 10 * 60 * 1000;

export function isSet(key: string): boolean {
  return readNote(key) === "1";
}

export function mark(key: string, on: boolean): void {
  if (on) writeNote(key, "1");
  else dropNote(key);
}

function recent(key: string): number[] {
  try {
    const a = JSON.parse(readNote(key) ?? "[]") as number[];
    return Array.isArray(a) ? a.filter((t) => Date.now() - t < WINDOW_MS) : [];
  } catch {
    return [];
  }
}

/** Returns how many crashes the last 10 minutes have seen, this one included. */
export function addCrash(key: string): number {
  const list = [...recent(key), Date.now()];
  writeNote(key, JSON.stringify(list));
  return list.length;
}

/** iOS kills a page that runs out of memory without any event, so a mark still set at the next boot means it died on screen. */
export function watchRun(key: string): void {
  const update = () => mark(key, !document.hidden);
  update();
  document.addEventListener("visibilitychange", update);
  addEventListener("pagehide", () => mark(key, false));
  addEventListener("pageshow", update);
}

export function diedOnScreen(key: string): boolean {
  const died = isSet(key);
  if (died) mark(key, false);
  return died;
}
