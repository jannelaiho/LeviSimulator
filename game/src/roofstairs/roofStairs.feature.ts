/**
 * Roof stairs and wall ladders: placed at load from the map data (plan.ts), made solid (solids.ts) and drawn
 * (view.ts). The climbing itself is the sim's (src/sim/climb.ts: CK.stair ramps, the CK.ladder act); this adds
 * only a short prompt at a ladder's foot. Off by default: ROOFSTAIRS_ENABLED.
 */
import { defineFeature } from "../features/context";
import { ROOFSTAIRS_ENABLED } from "../flags";
import { wallsOf } from "../npc/walls";
import type { SimState } from "../sim";
import { CK, type ClimbShape } from "../sim/climbShape";
import { type PlanResult, planRoofAccess, worldProbes } from "./plan";
import { RoofSolids } from "./solids";
import { RoofStairsView } from "./view";

/** the ladder prompt shows this long after you walk up to one (s), and again after you have been this far away (m) */
const PROMPT_S = 4;
const PROMPT_RESET_M = 3;
/** within this of a ladder's rails (m) */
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

export default defineFeature(
  "roofStairs",
  ROOFSTAIRS_ENABLED && {
    mount(ctx) {
      const w = ctx.world;
      const plan = planRoofAccess(w.features.buildings, w.features.venues, w.roofs, worldProbes(w), w.windows);
      const solids = new RoofSolids(plan.list);
      w.addSolids(solids);
      // NPC walkers steer round building footprints only (src/npc/walls.ts): the towers and ladders join them
      const walls = wallsOf(w);
      for (const o of solids.outlines) walls.addFootprint(o);
      // and nothing placed by rule from here on stands in the way up (vending machines, built snowmen)
      const q = solids.approaches;
      for (let i = 0; i < q.length; i += 3) w.keepClear.capsule(q[i], q[i + 1], q[i], q[i + 1], q[i + 2]);
      const view = new RoofStairsView(plan.list, w.meta.size / 2);
      w.root.add(view.group);
      ctx.onFrame("sky", () => view.update(ctx.camera));
      ctx.onDispose(() => view.dispose());

      // "Space climb the ladder" at a ladder's foot, a few seconds each time you come to one
      const near: ClimbShape[] = [];
      let shownAt = -1;
      let armed = true;
      ctx.onPromptOverride((s: SimState) => {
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
        return s.time - shownAt < PROMPT_S ? "<b>Space</b> climb the ladder" : null;
      });

      const handle: RoofStairs = { plan, solids, view };
      ctx.debug("roofStairs", handle);
      return handle;
    },
  },
);
