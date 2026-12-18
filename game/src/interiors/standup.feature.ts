import { defineFeature } from "../features/context";
import { Standup } from "./meetroom";

export default defineFeature("standup", {
  after: ["quests", "interiors", "net"],
  mount(ctx) {
    ctx.get("interiors").meetHook = new Standup({ net: ctx.get("net"), getState: ctx.state, toast: ctx.toast, choice: ctx.ui.choice });
  },
});
