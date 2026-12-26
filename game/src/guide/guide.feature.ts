import { defineFeature } from "../features/context";
import { MEET_ID } from "../interiors/meetroom";
import { wx } from "../weather/state";
import { Guide } from "./index";

export default defineFeature("guide", {
  after: ["events", "phone", "net", "interiors", "scores", "profiles", "tours", "minigames", "snowball", "season", "maps"],
  mount(ctx) {
    const events = ctx.get("events");
    const phone = ctx.get("phone");
    const net = ctx.get("net");
    const interiors = ctx.get("interiors");
    const tours = ctx.get("tours");
    const minigames = ctx.get("minigames");
    const snowball = ctx.get("snowball");
    const season = ctx.get("season");
    const scores = ctx.get("scores");
    const profiles = ctx.get("profiles");
    const guide = new Guide({
      scene: ctx.scene,
      world: ctx.world,
      commands: ctx.commands,
      getState: ctx.state,
      places: events.places,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      target: (t) => (events.guideTarget = t),
      targeted: () => events.guideTarget,
      openGuide: (id) => phone.openAt("guide", id),
      closePhone: () => phone.close(),
      openApp: (a) => (a === "map" ? (phone.close(), ctx.ui.toggleMap(true)) : phone.openAt(a === "friends" ? "calls" : a)),
      arriving: () => !!ctx.maybe("arrival")?.firstDay(),
      online: () => net.client.isOnline,
      tourStart: (id) => tours.startOf(id),
      tourDesk: () => tours.desk ?? null,
      ice: () => minigames.ice?.hut ?? null,
      molkky: () => minigames.molkky?.site ?? null,
      fightSpot: () => snowball.fight.spots[0] ?? null,
      fireworks: () => {
        const sp = season.standPos;
        return sp && (sp[0] || sp[1]) ? { x: sp[0], z: sp[1] } : null;
      },
      meet: () => {
        const d = interiors.interiorWorld(MEET_ID)?.door;
        return d ? { x: d.x, z: d.z } : null;
      },
      lessons: () => ctx.maybe("lesson")?.boards ?? [],
      helipad: () => ctx.maybe("heli")?.pad ?? null,
      cabins: () => (ctx.maybe("cabins")?.doors ?? []).map((d) => ({ x: d.door[0], z: d.door[1] })),
      hut: () => ctx.maybe("hut")?.at ?? null,
      dayRun: () => ctx.maybe("dayrun")?.today() ?? null,
      coldPost: () => ctx.maybe("coldspot")?.post() ?? null,
      newsStand: () => ctx.maybe("pressphoto")?.stand() ?? null,
      coldNight: () => ctx.maybe("coldspot")?.night() ?? false,
      weather: () => wx.kind,
      ach: (id) => {
        const ch = profiles.playing;
        const achv = ctx.maybe("achievements");
        return !!(ch && achv && (achv.store.of(ch.id).got[id] ?? 0) > 0);
      },
      downhillM: () => {
        const ch = profiles.playing;
        return (ch && ctx.maybe("achievements")?.store.of(ch.id).m.km_down) || 0;
      },
      crawlBest: () => {
        const ch = profiles.playing;
        return (ch && ctx.maybe("achievements")?.store.of(ch.id).m.crawl) || 0;
      },
      pb: (b) => {
        const ch = profiles.playing;
        return !!(ch && scores.store.of(ch.id).pb[b]);
      },
      picture: (id) => ctx.maybe(id)?.leaves() ?? null,
      live: (k) => !!events.rules.active(ctx.state().time, k as never),
    });
    phone.guideApp = guide.phoneApp();
    ctx.get("maps").big.guidePois = () => guide.mapPois();
    ctx.onFrame("afterVehicles", (f) => guide.update(f.dt, ctx.playing(), f.paused || ctx.ui.choice.isOpen || phone.isOpen));
    return guide;
  },
});
