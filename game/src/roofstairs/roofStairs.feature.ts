import { defineFeature } from "../features/context";
import type { FlightAt } from "../npc/body/steps";
import { wallsOf } from "../npc/walls";
import type { SimState } from "../sim";
import { CK, type ClimbShape } from "../sim/climbShape";
import { TIME_SCALE } from "../sim/timeScale";
import { forestRegistry } from "../world/trees";
import { type PlanResult, planRoofAccess, worldProbes } from "./plan";
import { RoofSolids } from "./solids";
import { RoofStairsView } from "./view";

const PROMPT_S = 4;
const PROMPT_RESET_M = 3;
const PROMPT_NEAR = 1.3;

export interface RoofStairs {
  plan: PlanResult;
  solids: RoofSolids;
  view: RoofStairsView;
}

declare module "../features/context" {
  interface Handles {
    roofStairs: RoofStairs;
  }
}

export default defineFeature("roofStairs", {
  after: ["net"],
  mount(ctx) {
    const w = ctx.world;
    const probes = worldProbes(w);
    const taken = (x: number, z: number, r: number) => probes.taken(x, z, r) || !!forestRegistry.current?.treeBaseNear(x, z, r, true);
    const plan = planRoofAccess(w.features.buildings, w.features.venues, w.roofs, { ...probes, taken }, w.windows);
    const solids = new RoofSolids(plan.list);
    w.addSolids(solids);
    const walls = wallsOf(w);
    for (const o of solids.outlines) walls.addFootprint(o);
    const q = solids.approaches;
    for (let i = 0; i < q.length; i += 3) w.keepClear.capsule(q[i], q[i + 1], q[i], q[i + 1], q[i + 2]);
    const view = new RoofStairsView(plan.list, w.meta.size / 2, undefined, w.roofs);
    w.root.add(view.group);
    ctx.onFrame("sky", () => view.update(ctx.camera));
    ctx.onDispose(() => view.dispose());
    const flightAt: FlightAt = (x, y, z) => solids.flightAt(x, y, z);
    ctx.avatar.flightAt = flightAt;
    ctx.get("net").remotes.flightAt = flightAt;

    // "Space climb the ladder" at a ladder's foot, a few seconds each time you come to one
    const near: ClimbShape[] = [];
    let shownAt = -1;
    let armed = true;
    ctx.onPromptNote((s: SimState) => {
      const p = s.player;
      if (s.interior || p.mode !== "walk" || p.clm || !p.grounded) return null;
      const n = solids.climbShapes(p.x, p.z, PROMPT_RESET_M, near, 0);
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        const sh = near[i];
        if (sh.ck !== CK.ladder || p.y > sh.base + 1) continue;
        best = Math.min(best, Math.hypot(sh.x - p.x, sh.z - p.z));
      }
      if (best > PROMPT_RESET_M) armed = true;
      if (best > PROMPT_NEAR) return null;
      if (armed) {
        armed = false;
        shownAt = s.time;
      }
      return (s.time - shownAt) / TIME_SCALE < PROMPT_S ? "<b>Space</b> climb the ladder" : null;
    });

    const handle: RoofStairs = { plan, solids, view };
    ctx.debug("roofStairs", handle);
    return handle;
  },
});
