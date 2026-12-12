/**
 * Meet-up beams and taxi rides to a friend (src/social/meetup.ts): the phone's taxi button and the social list's
 * "meet me" offers. It refuses to start while a game or a ride is going on.
 */
import { defineFeature } from "../features/context";
import { Meetup } from "./meetup";

declare module "../features/context" {
  interface Handles {
    meetup: Meetup;
  }
}

export default defineFeature("meetup", {
  after: ["net", "interiors", "social", "phone", "minigames", "shotski", "conga", "snowball", "ride", "tours", "sledHill", "join"],
  mount(ctx) {
    const minigames = ctx.get("minigames");
    const conga = ctx.get("conga");
    const snowball = ctx.get("snowball");
    const ride = ctx.get("ride");
    const tours = ctx.get("tours");
    const sledHill = ctx.get("sledHill");
    const join = ctx.get("join");
    const meetup = new Meetup({
      world: ctx.world,
      net: ctx.get("net"),
      interiors: ctx.get("interiors"),
      commands: ctx.commands,
      getState: ctx.state,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      busy: () =>
        minigames.current || ctx.state().shotski?.run || conga.active || snowball.fight.joined
          ? "finish the game first"
          : ride.riding || tours.riding || sledHill.riding || join?.bus.riding
            ? "hop off first"
            : null,
    });
    ctx.get("social").meetup = meetup;
    ctx.get("phone").meetupTaxi = (id, nick) => meetup.taxiTo(id, nick);
    return meetup;
  },
});
