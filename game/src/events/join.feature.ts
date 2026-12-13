/**
 * The join-in events (src/events/join.ts): the bus line, the torch run, the clap and the lying-down pose that other
 * players can share. Published so the frame loop can read `busy` and `camLift`, and the meetup and map hop checks
 * can ask whether the player is on the bus.
 */
import { defineFeature } from "../features/context";
import { mountJoin, type JoinApi } from "./join";

declare module "../features/context" {
  interface Handles {
    join: JoinApi;
  }
}

export default defineFeature("join", {
  after: ["net", "events", "phone", "season", "maps", "minigames", "conga", "snowball", "ride", "tours", "sledHill"],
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
      lastShot: () => phone.lastShot,
      seasonStars: () => season.stats.stars,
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
    return join;
  },
});
