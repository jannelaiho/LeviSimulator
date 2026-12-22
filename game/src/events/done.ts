import type { Happening } from "./schedule";

export const doneEncounters = new Set<string>();

const KEEP_MIN = 180;

export function keepStarted(next: Happening | null, cur: Happening | null, started: boolean, time: number): Happening | null {
  return started && cur && next?.id !== cur.id && time >= cur.start && time < cur.end + KEEP_MIN ? cur : next;
}

export function loadClaimed(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function recallClaimed(key: string): string {
  const id = loadClaimed(key);
  if (id) doneEncounters.add(id);
  return id;
}

export function saveClaimed(key: string, id: string): void {
  try {
    localStorage.setItem(key, id);
  } catch {}
}
