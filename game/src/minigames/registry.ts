import type { MgCtx, Minigame } from "./common";

export interface MinigameSpec {
  readonly id: string;
  readonly create: (c: MgCtx) => Minigame;
}

export const defineMinigame = (id: string, create: (c: MgCtx) => Minigame): MinigameSpec => ({ id, create });

export function collectMinigames(mods: Record<string, MinigameSpec>): MinigameSpec[] {
  const out: MinigameSpec[] = [];
  const seen = new Set<string>();
  for (const path of Object.keys(mods).sort()) {
    const spec = mods[path];
    if (seen.has(spec.id)) throw new Error(`[minigames] duplicate id "${spec.id}" in ${path}`);
    seen.add(spec.id);
    out.push(spec);
  }
  return out;
}
