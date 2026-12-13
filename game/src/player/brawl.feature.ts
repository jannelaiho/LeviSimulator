/**
 * Brawls: the punch, guard and kick glue between the player, the NPCs and the sim (src/player/brawl). Published for the
 * key handler, the touch layer, the prompt line and the crime and police glue that hook into it.
 */
import { defineFeature } from "../features/context";
import { BrawlGlue } from "./brawl";

export default defineFeature("brawl", {
  after: ["net"],
  mount(ctx) {
    const brawl = new BrawlGlue(ctx.npcs, ctx.world, ctx.commands, ctx.state);
    brawl.connectNet(ctx.get("net"));
    return brawl;
  },
});
