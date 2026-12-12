/**
 * Hunting in the forest (src/player/hunting.ts): the licence, the hunters' lines and the kills the room shares.
 * Its menu rows and picks join the counters through counterExtras, after the rows of the systems main.ts still owns.
 */
import { defineFeature } from "../features/context";
import { addCounterExtra } from "../ui/counterExtras";
import { HuntGlue } from "./hunting";

declare module "../features/context" {
  interface Handles {
    hunt: HuntGlue;
  }
}

// bear, moose and forest are listed because hunting wraps the forest event hooks they also wrap.
export default defineFeature("hunt", {
  after: ["bear", "moose", "forest", "crime", "net", "phone"],
  mount(ctx) {
    const crime = ctx.get("crime");
    const phone = ctx.get("phone");
    const hunt = new HuntGlue({
      npcs: ctx.npcs,
      guns: crime.guns,
      world: ctx.world,
      blood: crime.blood,
      commands: ctx.commands,
      getState: ctx.state,
      toast: ctx.toast,
      hudRoot: ctx.hud.root,
      lastShot: () => phone.lastShot,
    });
    hunt.connectNet(ctx.get("net"));
    ctx.onDispose(addCounterExtra({ rows: (sub) => hunt.extendMenu(sub, []), pick: (e) => hunt.onPick(e) }));
    ctx.onFrame("player", () => hunt.update());
    ctx.debug("hunt", hunt);
    return hunt;
  },
});
