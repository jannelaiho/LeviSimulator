import { artModel } from "../art/hooks";
import { defineFeature } from "../features/context";
import { xcNet, type XcHit } from "../sim/xcTrack";
import { artVillage } from "./artVillage";
import { litSpruces } from "./litSpruces";
import { propsRegistry } from "./propsRegistry";
import { forestRegistry } from "./trees";

export default defineFeature("artVillage", {
  mount(ctx) {
    const extras = artModel("villageExtras");
    if (!extras) return;
    let placed = false;
    // on the first frame every feature has chosen the spots it takes at the start, so those are the same in every style
    ctx.onFrame("sky", () => {
      if (placed) return;
      placed = true;
      const { world } = ctx;
      const props = propsRegistry.current;
      if (!props || !world.placement) return;
      const tracks = xcNet(world.features),
        hit = {} as XcHit;
      const treeNear = (x: number, z: number, r: number): boolean => {
        let near = false;
        forestRegistry.current?.eachTrunk(x, z, r, () => void (near = true));
        for (let i = 0; i < litSpruces.length && !near; i += 3) near = Math.hypot(litSpruces[i] - x, litSpruces[i + 1] - z) < r + litSpruces[i + 2] * 0.22;
        return near;
      };
      ctx.scene.add(
        extras(
          artVillage(world.features, props, {
            heightAt: world.heightAt,
            pisteAt: world.pisteAt,
            onXc: (x, z, margin) => tracks.at(x, z, hit, margin) !== null,
            treeNear,
            placement: world.placement,
            keepClear: world.keepClear,
          }),
        ),
      );
    });
  },
});
