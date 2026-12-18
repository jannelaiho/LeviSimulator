import { defineFeature } from "../features/context";
import { initSkiRob } from "./skirob";

export default defineFeature("skirob", {
  after: ["crime", "wheels"],
  mount(ctx) {
    initSkiRob({ npcs: ctx.npcs, getState: ctx.state, wheels: ctx.get("wheels"), notice: (t) => ctx.hud.toast(t) });
  },
});
