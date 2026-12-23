import { firePlan } from "../events/firePlan";
import { hash01 } from "../npc/rng";
import type { BurstKind, Launch } from "./fireworks";
import type { ShowSites } from "./newYear";

const KINDS: BurstKind[] = ["peony", "peony", "chrys", "willow", "ring", "palm"];
const MINUTES_A_DAY = 1440;
/** lower than the midnight show, so that the bursts are in the picture from the square */
const LOW_FUSE_S = 2.1;

/** What goes up in one minute of the weekend fireworks, from the slope the New Year show uses, because nobody can look straight up. */
export function villageShells(minute: number, sites: ShowSites): Launch[] {
  const ofDay = ((minute % MINUTES_A_DAY) + MINUTES_A_DAY) % MINUTES_A_DAY;
  const plan = firePlan(ofDay);
  if (!plan) return [];
  return Array.from({ length: plan.k }, (_, i) => {
    const h = (salt: number) => hash01(plan.seed % 1_000_003, i, salt);
    const [x, z] = sites.main[(ofDay + i) % sites.main.length];
    return {
      t: minute,
      x: x + (h(1) - 0.5) * 60,
      z: z + (h(2) - 0.5) * 60,
      kind: KINDS[Math.floor(h(3) * KINDS.length)],
      size: 1,
      fuse: LOW_FUSE_S + h(4) * 0.4,
      seed: (plan.seed % 1_000_003) + i,
    };
  });
}
