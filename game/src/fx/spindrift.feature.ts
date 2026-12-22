import { defineFeature } from "../features/context";
import { place } from "../place";
import { quality } from "../render/quality";
import { weather } from "../render/weather";
import { flakeWind } from "../world/snowfall";
import { type DriftAir, Spindrift } from "./spindrift";

export default defineFeature(
  "spindrift",
  place.snow && {
    mount(ctx) {
      const { ground, sky, forestDensityAt } = ctx.world;
      const drift = new Spindrift(
        ground.detailTex,
        (x, z) => ground.hf.heightAt(x, z),
        (x, z) => forestDensityAt?.(x, z) ?? 0,
      );
      const air: DriftAir = { windMs: 0, tempC: 0, blowX: 0, blowZ: 0 };
      ctx.scene.add(drift.mesh);
      ctx.onFrame("sky", (f) => {
        if (quality.tier === "low" || f.bg || f.state.interior) {
          drift.hide();
          return;
        }
        air.windMs = Math.hypot(weather.windX, weather.windZ);
        air.tempC = weather.tempC ?? -5;
        air.blowX = flakeWind.x;
        air.blowZ = flakeWind.y;
        drift.update(f.dt, ctx.camera.position, air, sky);
      });
      ctx.debug("spindrift", drift);
    },
  },
);
