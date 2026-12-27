import { defineFeature } from "../features/context";
import { radioAvailable } from "../radio/api";
import { SocialSystem } from ".";
import { installSocialExtras } from "./extras";

export default defineFeature("social", {
  after: ["net", "interiors", "events", "minigames", "phone", "keys", "bum"],
  mount(ctx) {
    const minigames = ctx.get("minigames");
    const phone = ctx.get("phone");
    const choice = ctx.ui.choice;
    const net = ctx.get("net");
    const interiors = ctx.get("interiors");
    const events = ctx.get("events");
    const social = new SocialSystem({
      hudRoot: ctx.hud.root,
      world: ctx.world,
      net,
      events,
      interiors,
      commands: ctx.commands,
      getState: ctx.state,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      spots: () => {
        const out: { act: string; x: number; z: number; r: number; label: string; title: string }[] = [];
        const m = minigames.molkky?.spot,
          i = minigames.ice?.spot;
        if (m) out.push({ act: "molkky", x: m.x, z: m.z, r: 16, label: "at the mölkky court", title: "Mölkky at the village green" });
        if (i) out.push({ act: "icefish", x: i.x, z: i.z, r: 14, label: "at the ice-fishing hut", title: "Ice fishing at the hut" });
        return out;
      },
      busy: () => !!minigames.current || !!ctx.maybe("race")?.book.race,
      keyBusy: (code) => (code === "KeyB" && ctx.drive.usesB(ctx.state())) || (code === "KeyK" && radioAvailable(ctx.state())),
      closePhone: () => phone.close(),
      activity: (s) => {
        const r = s.shotski?.run;
        return r ? { act: "shotski", open: r.phase === "gather" && r.who.some((w) => w === -1) } : null;
      },
    });
    phone.together = (el) => social.fillPhone(el);
    const inShow = (): boolean => events.karaoke.visible || interiors.bar.busy;
    const extras = installSocialExtras({
      world: ctx.world,
      npcs: ctx.npcs,
      events,
      interiors,
      net,
      commands: ctx.commands,
      bum: ctx.get("bum"),
      getState: ctx.state,
      playing: () => ctx.playing(),
      handsBusy: () => inShow() || interiors.fight.fighting,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      choice,
    });
    ctx.onFrame("afterVehicles", (f) => {
      // Runs just before the phone updates, so the list sees it open one extra frame when it closes itself.
      social.update(f.dt, f.state, f.playing, f.paused || choice.isOpen || phone.isOpen || inShow());
      extras.update(f.dt, f.state, f.paused || !f.playing);
    });
    ctx.debug("social", social);
    return social;
  },
});
