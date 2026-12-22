import type { DayReply } from "./proto";

export interface Mine {
  day: number;
  id: string;
  score: number;
  note: string;
  unsent?: { time: number; run: string };
  table?: Pick<DayReply, "n" | "rows"> & { place: number };
}

const KEY = "levisim.dayrun.v1";

export class DayStore {
  private all: Record<string, Mine> = {};

  constructor() {
    try {
      const j = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Partial<Mine>> | null;
      for (const [who, m] of Object.entries(j ?? {}))
        if (m && typeof m.day === "number" && typeof m.id === "string" && typeof m.score === "number")
          this.all[who] = { ...m, note: String(m.note ?? "") } as Mine;
    } catch {}
  }

  of(who: string): Mine | null {
    return this.all[who] ?? null;
  }

  put(who: string, m: Mine): void {
    this.all[who] = m;
    for (const [w, x] of Object.entries(this.all)) if (x.day < m.day - 1) delete this.all[w];
    try {
      localStorage.setItem(KEY, JSON.stringify(this.all));
    } catch (e) {
      console.warn("dayrun: could not save", e);
    }
  }
}
