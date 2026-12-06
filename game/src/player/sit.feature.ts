/**
 * Sitting on benches and chairs outdoors, and who sits where for NPC sitters (src/player/sit.ts). Registers
 * its E actions after the crime glue's and ski robbery's, keeping the tie order of equal-priority actions.
 */
import { defineFeature } from "../features/context";
import { initSitting } from "./sit";

export default defineFeature("sit", {
  after: ["crime", "skirob", "net"],
  mount(ctx) {
    const net = ctx.get("net");
    initSitting({ world: ctx.world, getState: ctx.state, remotes: () => net.remotes.map.values() });
  },
});
