import { defineFeature } from "../features/context";
import { bankSupport } from "../sim/snowBank";
import { BankFx } from "./bankFx";
import { snowSinkAt } from "./snowDepth";

declare module "../features/context" {
  interface Handles {
    banks: BankFx;
  }
}

const AIRBORNE_M = 0.3;
const BANK_MIN_M = 0.02;

export default defineFeature("banks", {
  after: ["net"],
  mount(ctx) {
    const world = ctx.world;
    ctx.npcs.setSinkAt((x, y, z) => {
      if (y - world.heightAt(x, z) > AIRBORNE_M) return 0;
      const b = bankSupport(world.snowBankAt?.(x, z) ?? 0);
      return b > BANK_MIN_M ? -b : snowSinkAt(x, z);
    });
    const fx = new BankFx(ctx.scene, world);
    const net = ctx.get("net");
    ctx.onFrame("afterRemotes", (f) => fx.update(f.paused || !f.playing ? 0 : f.dt, f.state, ctx.camera, net.remotes.map.values()), { after: ["skiSpray"] });
    return fx;
  },
});
