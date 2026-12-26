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
    phone.camera.camBlocked = () => (ctx.get("crime").guns.drawn() ? "Put the gun away before filming." : null);
    phone.camera.inFrame = () => ctx.npcs.forest.animalInFrame(30);
    // social sees the phone as open for one extra frame when it closes itself
    ctx.onFrame("afterVehicles", (f) => phone.update(f.dt), { after: ["social"] });
    return phone;
  },
});
