import { defineFeature } from "../../../features/context";
import type { ToursGlue } from "../../../../../places/levi/content/tours";

// biome-ignore lint/plugin/no-unknown-cast: an inert stand-in for the tours handle; only the members the core reads exist
const none = {
  riding: false,
  huskyRiding: false,
  feeding: false,
  active: null,
  desk: null,
  herd: [],
  boarders: [],
  startOf: () => null,
  steer: () => {},
  tick: () => {},
  update: () => {},
} as unknown as ToursGlue;

export default defineFeature("tours", { mount: () => none });
