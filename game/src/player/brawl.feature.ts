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
