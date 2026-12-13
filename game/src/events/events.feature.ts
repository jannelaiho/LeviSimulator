/**
 * The village events (src/events/index.ts): the day plan, the bus, karaoke, beacons and the map schedule.
 * Published for the frame loop, the key handler, the quests and the features that read the plan.
 */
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
