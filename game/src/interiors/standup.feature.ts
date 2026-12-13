/**
 * The stand-up screen in Kokoustila Poro (src/interiors/meetroom.ts), synced between players over the quest
 * relay. Wraps net.onQuest, so it must come after the quests, which set it without wrapping.
 */
import { defineFeature } from "../features/context";
import { Standup } from "./meetroom";

export default defineFeature("standup", {
  after: ["quests", "interiors", "net"],
  mount(ctx) {
    ctx.get("interiors").meetHook = new Standup({ net: ctx.get("net"), getState: ctx.state, toast: ctx.toast, choice: ctx.ui.choice });
  },
});
