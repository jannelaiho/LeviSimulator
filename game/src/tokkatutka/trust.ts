const LIMIT = 3;
const WORST = 5;
const KEY = "levi.tokkatutka.lies.";
const now = new Map<string, number>();

export const doubted = (lies: number): boolean => lies >= LIMIT;

/** How many lies the drivers remember after one more press. */
export const remembered = (lies: number, real: boolean): number => (real ? Math.max(0, lies - 1) : Math.min(WORST, lies + 1));

export function loadLies(who: string): number {
  const known = now.get(who);
  if (known !== undefined) return known;
  try {
    const n = Number(localStorage.getItem(KEY + who));
    return Number.isInteger(n) ? Math.max(0, Math.min(WORST, n)) : 0;
  } catch {
    return 0;
  }
}

export function saveLies(who: string, lies: number): void {
  now.set(who, lies);
  try {
    localStorage.setItem(KEY + who, String(lies));
  } catch {}
}
