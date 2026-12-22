export const LOST_KEY = "levisim.gfx.lost";
const WINDOW_MS = 10 * 60 * 1000;

export function isSet(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function mark(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // storage blocked: nothing can be remembered between visits
  }
}

function recent(key: string): number[] {
  try {
    const a = JSON.parse(localStorage.getItem(key) ?? "[]") as number[];
    return Array.isArray(a) ? a.filter((t) => Date.now() - t < WINDOW_MS) : [];
  } catch {
    return [];
  }
}

/** Returns how many crashes the last 10 minutes have seen, this one included. */
export function addCrash(key: string): number {
  const list = [...recent(key), Date.now()];
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {}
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
