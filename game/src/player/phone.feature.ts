/**
 * The phone: apps, camera, selfie view and the profile app (src/player/phone). Published for the key handler, the touch
 * layer and the features that add apps or pages.
 */
import { defineFeature } from "../features/context";
import { Phone } from "./phone";

export default defineFeature("phone", {
  after: ["net", "interiors", "events", "profiles", "wheels", "crime"],
  mount(ctx) {
    const phone = new Phone({
      hudRoot: ctx.hud.root,
      controls: ctx.controls,
      rig: ctx.rig,
      world: ctx.world,
      net: ctx.get("net"),
      events: ctx.get("events"),
      interiors: ctx.get("interiors"),
      wheels: () => ctx.get("wheels"),
      commands: ctx.commands,
      getState: ctx.state,
      toggleMap: (on) => ctx.ui.toggleMap(on),
      toast: (text, kind = "info") => ctx.toast(text, kind),
    });
    phone.extraApp = ctx.get("profiles").phoneApp(ctx.state);
    phone.camBlocked = () => (ctx.get("crime").guns.drawn() ? "Put the gun away before filming." : null);
    phone.inFrame = () => ctx.npcs.forest.animalInFrame(30);
    // after the social list, which sees the phone as open for one extra frame when it closes itself
    ctx.onFrame("afterVehicles", (f) => phone.update(f.dt), { after: ["social"] });
    return phone;
  },
});
