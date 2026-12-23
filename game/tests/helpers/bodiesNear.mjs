import { BodyIndex } from "../../src/npc/bodyIndex.ts";

/** `NpcSystem.bodiesNear` over a list that a test changes between two frames. */
export function bodiesNear(bodies) {
  const index = new BodyIndex();
  return (x, z, reach, out) => {
    index.stale();
    return index.near(bodies, x, z, reach, out);
  };
}
