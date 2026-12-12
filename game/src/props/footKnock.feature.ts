/**
 * Punching, kicking and tackling things over on foot (src/props/footKnock.ts): snowmen, knocked props and what
 * a swing can reach. Published as "footKnock"; the brawl glue hands its swings to it.
 */
import { defineFeature } from "../features/context";
import { FootKnock } from "./footKnock";

declare module "../features/context" {
  interface Handles {
    footKnock: FootKnock;
  }
}

export default defineFeature("footKnock", {
  after: ["brawl", "net", "snowball", "ride", "impacts"],
  mount(ctx) {
    const footKnock = new FootKnock({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      getState: ctx.state,
      commands: ctx.commands,
      net: ctx.get("net"),
      avatar: ctx.avatar,
      snowball: ctx.get("snowball"),
      ride: ctx.get("ride"),
    });
    ctx.get("brawl").knock = footKnock;
    ctx.onTick("afterStep", (t) => footKnock.tick(t.state, t.dt));
    ctx.onFrame("afterVehicles", (f) => footKnock.frame(f.dt, f.paused), { after: ["impacts"] });
    ctx.debugGlobal("__leviKnock", footKnock);
    return footKnock;
  },
});
