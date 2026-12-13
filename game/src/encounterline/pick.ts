/** Which live encounter the HUD line names, and how it reads. Pure so a unit test can run it. */
export interface Pickable {
  title: string;
  x: number;
  z: number;
  /** world minutes left, NaN when unknown */
  left: number;
}

/** The nearest one with a place; one with no place only if nothing has one. Returns its index, or -1. */
export function pickNearest(list: readonly Pickable[], n: number, px: number, pz: number): number {
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < n; i++) {
    const e = list[i];
    const d = Number.isNaN(e.x) ? 1e9 : Math.hypot(e.x - px, e.z - pz);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

export function timeLeft(minutes: number): string {
  if (!(minutes > 0)) return "";
  if (minutes < 60) return `${Math.ceil(minutes)} min`;
  const total = Math.ceil(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function lineText(title: string, left: number, others: number): string {
  const t = timeLeft(left);
  return `${title}${t ? ` · ${t}` : ""}${others > 0 ? ` +${others}` : ""}`;
}
