import type { SimState } from "../sim/types";

export const onFoot = (s: SimState): boolean => !s.interior && (s.player.mode === "walk" || s.player.mode === "ski");
