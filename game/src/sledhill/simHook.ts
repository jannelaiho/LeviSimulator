import type { SimInput, SimState, SimWorld } from "../sim/types";

export const sledSim: {
  step: null | ((s: SimState, inp: SimInput, w: SimWorld, dt: number) => boolean);
  riding: boolean;
  label: string | null;
} = { step: null, riding: false, label: null };
