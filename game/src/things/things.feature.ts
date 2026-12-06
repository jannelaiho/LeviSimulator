/**
 * Things that do something (src/things): fires that warm you, yard props you can use, readable boards, Nosto
 * ATMs and vending machines.
 */
import { defineFeature } from "../features/context";
import { THINGS_ENABLED } from "../flags";
import { ThingsGlue } from "./index";

export default defineFeature(
  "things",
  THINGS_ENABLED && {
    // registers its E actions where it always did, after the prop knocks: equal priorities tie in order
    after: ["events", "cards", "footKnock"],
    mount(ctx) {
      const events = ctx.get("events");
      const cards = ctx.get("cards");
      const things = new ThingsGlue({
        scene: ctx.scene,
        world: ctx.world,
        hudRoot: ctx.hud.root,
        commands: ctx.commands,
        getState: ctx.state,
        toast: ctx.toast,
        openMenu: ctx.ui.openMenu,
        closeMenu: ctx.ui.closeMenu,
        menuOpen: ctx.ui.menuOpen,
        openMap: () => ctx.ui.toggleMap(true),
        happenings: (now) => events.rules.around(now),
        givePack: cards ? (reason) => cards.give(reason) : undefined,
      });
      ctx.onFrame("beforeAvatar", (f) => things.update(f.paused ? 0 : f.dt, f.state, f.playing && !f.paused));
      ctx.debugGlobal("__leviThings", things);
    },
  },
);
