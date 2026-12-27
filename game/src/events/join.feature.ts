import { defineFeature } from "../features/context";
import { mountJoin, type JoinApi } from "./join";

declare module "../features/context" {
  interface Handles {
    join: JoinApi;
  }
}

export default defineFeature("join", {
  after: ["net", "events", "phone", "season", "maps", "minigames", "conga", "snowball", "ride", "tours", "sledHill", "wheels"],
  mount(ctx) {
    const events = ctx.get("events");
    const phone = ctx.get("phone");
    const season = ctx.get("season");
    const join = mountJoin({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      net: ctx.get("net"),
      avatar: ctx.avatar,
      getState: ctx.state,
      camera: ctx.camera,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      rules: events.rules,
      tour: events.tour,
      lastShot: () => phone.camera.lastShot,
      seasonStars: () => season.stats.stars,
      wheels: ctx.get("wheels"),
    });
    const minigames = ctx.get("minigames");
    const conga = ctx.get("conga");
    const snowball = ctx.get("snowball");
    const ride = ctx.get("ride");
    const tours = ctx.get("tours");
    const sledHill = ctx.get("sledHill");
    ctx.get("maps").big.hopBusy = () =>
      minigames.current || conga.active || snowball.fight.joined
        ? "finish the game first"
        : ride.riding || tours.riding || sledHill.riding || join.bus.riding
          ? "hop off first"
          : null;
    ctx.onTick("beforeStep", (t) => join.steer(t.input));
    ctx.onTick("afterStep", (t) => join.tick(t.state, t.dt));
    ctx.onFrame("sky", (f) => join.update(f.paused ? 0 : f.dt, f.state));
    ctx.onFrame("afterRemotes", (f) => join.frame(f.paused ? 0 : f.dt, f.pos, f.state.player.yaw, ctx.avatar));
    ctx.debug("join", join);
    return join;
  },
});
