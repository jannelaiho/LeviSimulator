/**
 * Who sits on which seat (src/player/npcSitSync.ts): the shared NPC sitting schedule online. Wraps
 * net.onQuest, so it comes after the quests.
 */
import { defineFeature } from "../features/context";
import { initNpcSitSync } from "./npcSitSync";

export default defineFeature("npcSitSync", {
  after: ["quests", "net"],
  mount(ctx) {
    initNpcSitSync({ npcs: ctx.npcs, net: ctx.get("net"), getState: ctx.state });
  },
});
