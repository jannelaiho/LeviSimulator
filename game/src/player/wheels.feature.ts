/**
 * The gear, emote and tab wheels (src/player/wheels.ts). Published for the key handler, the touch buttons, the
 * phone and the features that add gear or emote entries or chain the emote hooks.
 */
import { defineFeature } from "../features/context";
import { Wheels } from "./wheels";

export default defineFeature("wheels", {
  after: ["net", "interiors", "brawl", "quests"],
  mount(ctx) {
    const wheels = new Wheels({
      hudRoot: ctx.hud.root,
      controls: ctx.controls,
      avatar: ctx.avatar,
      npcs: ctx.npcs,
      interiors: ctx.get("interiors"),
      net: ctx.get("net"),
      rig: ctx.rig,
      brawl: ctx.get("brawl"),
      commands: ctx.commands,
      getState: ctx.state,
      toggleMap: (on) => ctx.ui.toggleMap(on),
      toast: (text) => ctx.toast(text, "info"),
      // the phone is built after this mounts, so it is looked up when the wheel asks
      openPhone: () => ctx.maybe("phone")?.open(),
    });
    ctx.debug("wheels", wheels);
    return wheels;
  },
});
