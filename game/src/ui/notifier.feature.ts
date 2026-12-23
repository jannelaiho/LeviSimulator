import { filmPlaying } from "../cutscene/holdSkip";
import { defineFeature } from "../features/context";
import { TOUCH } from "./device";
import { Notifier } from "./notif";
import { popCardOpen } from "./popCard";

declare module "../features/context" {
  interface Handles {
    notifier: Notifier;
  }
}

export default defineFeature("notifier", {
  after: ["phone", "wheels", "net", "maps"],
  mount(ctx) {
    const phone = ctx.get("phone");
    const wheels = ctx.get("wheels");
    const { chat } = ctx.get("net");
    const notifier = new Notifier({
      hudRoot: ctx.hud.root,
      open: (app, item) => phone.openAt(app, item),
      phoneOpen: () => phone.isOpen,
      covered: () => filmPlaying() || ctx.ui.overlayOpen() || popCardOpen() || wheels.isOpen || (TOUCH && chat.isOpen),
    });
    phone.homeExtra = (scr) => notifier.fillHome(scr);
    phone.notifKey = () => notifier.openKey();
    phone.newsItem = (app) => notifier.newestItem(app);
    phone.onShow = (app) => notifier.seen(app);
    const { big } = ctx.get("maps");
    big.unread = () => notifier.unread("maps") > 0;
    big.onOpen = () => notifier.seen("maps");
    ctx.onFrame("afterVehicles", (f) => notifier.update(f.dt, f.state, f.active));
    ctx.debugGlobal("__leviNotif", notifier);
    return notifier;
  },
});
