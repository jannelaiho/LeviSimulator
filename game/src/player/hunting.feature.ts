import { defineFeature } from "../features/context";
import { addCounterExtra } from "../ui/counterExtras";
import { serialize, type SimState } from "../sim";
import { HuntGlue } from "./hunting";
import { cleanHunt } from "./huntSave";
import { takeBrowserWide } from "./browserWide";

declare module "../features/context" {
  interface Handles {
    hunt: HuntGlue;
  }
}

// bear, moose and forest are listed because hunting wraps the forest event hooks they also wrap.
export default defineFeature("hunt", {
  after: ["bear", "moose", "forest", "crime", "net", "phone", "profiles", "npcShare"],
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
      lastShot: () => phone.camera.lastShot,
      share: ctx.get("npcShare"),
    });
    hunt.connectNet(ctx.get("net"));
    ctx.onDispose(addCounterExtra({ rows: (sub) => hunt.extendMenu(sub, []), pick: (e) => hunt.onPick(e) }));
    const profiles = ctx.get("profiles");
    let lastState: SimState | null = null;
    ctx.onFrame("player", ({ state: s, dt }) => {
      if (s !== lastState && ctx.playing()) {
        lastState = s;
        hunt.party.quit();
        if (s.hunt) s.hunt = cleanHunt(s.hunt);
        else
          takeBrowserWide(
            "levisim.hunt",
            (raw) => (s.hunt = cleanHunt(raw)),
            () => profiles.save(s, serialize(s)),
          );
      }
      hunt.update(dt);
    });
    ctx.debug("hunt", hunt);
    return hunt;
  },
});
