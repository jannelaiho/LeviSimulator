/**
 * Tow rope behind a friend's snowmobile (src/tow). Published as "tow"; `window.__levi.tow` for tests.
 */
import { defineFeature } from "../features/context";
import { Tow } from "./index";

declare module "../features/context" {
  interface Handles {
    tow: Tow;
  }
}

export default defineFeature("tow", {
  after: ["net", "ride", "sledHill"],
  mount(ctx) {
    const sled = ctx.get("sledHill");
    const tow = new Tow(ctx.scene, ctx.get("net"), ctx.state, () => sled.towable);
    ctx.onTick("beforeStep", (t) => tow.tick(t.state, t.dt));
    ctx.onFrame("beforeAvatar", () => tow.frame(), { after: ["ride"] });
    ctx.debug("tow", tow);
    return tow;
  },
});
