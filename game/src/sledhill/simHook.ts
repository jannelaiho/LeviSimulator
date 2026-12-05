/**
 * (sled) The one hook the sim needs: while the player sits on a sled (mode "ski" with p.butt), src/sim/physics.ts
 * stepSki hands the step to the sled hill (src/sledhill/index.ts sets `step`). Returns true when it moved the player.
 * Kept in its own tiny module so the sim does not import the hill (three.js, NPCs) at all.
 */
import type { SimInput, SimState, SimWorld } from "../sim/types";

export const sledSim: {
  step: null | ((s: SimState, inp: SimInput, w: SimWorld, dt: number) => boolean);
  /** riding a sled right now (drive/impacts.ts: no "caught an edge" falls on a sled) */
  riding: boolean;
  /** HUD mode label while riding ("Tobogganing", "Tubing"…), null = the usual "Butt-sliding" */
  label: string | null;
} = { step: null, riding: false, label: null };
