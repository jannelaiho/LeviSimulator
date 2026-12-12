/**
 * The phone's notification banners and home-screen badges (src/ui/notif.ts). Published as "notifier" for the
 * features that raise or silence notifications.
 */
import { defineFeature } from "../features/context";
import { Notifier } from "./notif";

declare module "../features/context" {
  interface Handles {
    notifier: Notifier;
  }
}

export default defineFeature("notifier", {
  after: ["phone", "wheels"],
  mount(ctx) {
    const phone = ctx.get("phone");
    const wheels = ctx.get("wheels");
    const notifier = new Notifier({
      hudRoot: ctx.hud.root,
      open: (app, item) => phone.openAt(app, item),
      phoneOpen: () => phone.isOpen,
      covered: () => ctx.ui.overlayOpen() || wheels.isOpen,
    });
    phone.homeExtra = (scr) => notifier.fillHome(scr);
    phone.notifKey = () => notifier.openKey();
    phone.onShow = (app) => notifier.seen(app);
    ctx.onFrame("afterVehicles", (f) => notifier.update(f.dt, f.state, f.active));
    ctx.debugGlobal("__leviNotif", notifier);
    return notifier;
  },
});
