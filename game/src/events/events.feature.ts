import { defineFeature } from "../features/context";
import { EventSystem } from "./index";

export default defineFeature("events", {
  after: ["net"],
  mount(ctx) {
    const events = new EventSystem({ scene: ctx.scene, world: ctx.world, npcs: ctx.npcs, hudRoot: ctx.hud.root, net: ctx.get("net") });
    ctx.debug("events", events);
    return events;
  },
});
