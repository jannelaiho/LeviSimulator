/**
 * Tells the weather runtime where the lift tops are, so a blizzard can close the high lifts (src/weather/runtime.ts).
 */
import { defineFeature } from "../features/context";
import { wxBindWorld } from "./runtime";

export default defineFeature("weather", {
  mount(ctx) {
    wxBindWorld(ctx.world.features.lifts, ctx.world.heightAt);
  },
});
