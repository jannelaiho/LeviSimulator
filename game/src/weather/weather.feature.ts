import { defineFeature } from "../features/context";
import { wxBindWorld } from "./runtime";

export default defineFeature("weather", {
  mount(ctx) {
    wxBindWorld(ctx.world.features.lifts, ctx.world.heightAt);
  },
});
