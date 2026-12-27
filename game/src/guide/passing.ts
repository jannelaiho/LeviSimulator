import type { GuideCtx, GuideEntry, Pos } from "./catalogue";

export type Passing = Pos & Pick<GuideEntry, "id" | "name" | "icon"> & { when: string; line: string };

export function pickPassing(entries: readonly GuideEntry[], c: GuideCtx, posOf: (e: GuideEntry) => Pos | null): Passing | null {
  for (const e of entries) {
    const p = e.passing && !e.done?.(c) ? posOf(e) : null;
    if (p) return { id: e.id, name: e.name, icon: e.icon, when: e.when ?? "", line: e.pitch, x: p.x, z: p.z };
  }
  return null;
}
