/**
 * Taking skis from NPC skiers (src/crime/skirob.ts). Registers its E actions right after the crime glue's,
 * because actions of equal priority tie in registration order.
 */
import { defineFeature } from "../features/context";
import { initSkiRob } from "./skirob";
import { SKIROB_ENABLED } from "../flags";

export default defineFeature(
  "skirob",
  SKIROB_ENABLED && {
    after: ["crime", "wheels"],
    mount(ctx) {
      initSkiRob({ npcs: ctx.npcs, getState: ctx.state, wheels: ctx.get("wheels"), notice: (t) => ctx.hud.toast(t) });
    },
  },
);
