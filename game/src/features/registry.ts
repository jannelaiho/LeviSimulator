import type { Feature } from "./context";

const modules = import.meta.glob<Feature | readonly Feature[]>("../**/*.feature.ts", { eager: true, import: "default" });

export const FEATURES: readonly Feature[] = Object.keys(modules)
  .sort()
  .flatMap((k) => modules[k]);
