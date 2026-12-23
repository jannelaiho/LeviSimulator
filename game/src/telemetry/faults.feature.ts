import { defineFeature } from "../features/context";
import { FaultWatch } from "./faultWatch";
import { report } from "./report";
import { countsHere } from "./send";

const CHECK_MS = 2000;

/** Faults that throw nothing: a shader this device could not build, and a player who finds no room. */
export default defineFeature("faults", {
  after: ["net"],
  mount(ctx) {
    if (!countsHere(ctx.debugOn)) return;
    const net = ctx.get("net");
    const watch = new FaultWatch(report);
    const timer = window.setInterval(() => {
      if (!document.hidden) watch.shaders(ctx.renderer.getContext() as WebGL2RenderingContext, ctx.renderer.info.programs ?? []);
      watch.room(!document.hidden && ctx.playing() && net.id.online && !net.client.outdated && navigator.onLine, net.client.status, performance.now());
    }, CHECK_MS);
    ctx.onDispose(() => clearInterval(timer));
  },
});
