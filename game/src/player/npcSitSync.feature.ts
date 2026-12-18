import { defineFeature } from "../features/context";
import { initNpcSitSync } from "./npcSitSync";

export default defineFeature("npcSitSync", {
  after: ["quests", "net"],
  mount(ctx) {
    initNpcSitSync({ npcs: ctx.npcs, net: ctx.get("net"), getState: ctx.state });
  },
});
