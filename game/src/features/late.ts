import type { Feature } from "./context";
import { pickFeatures } from "./pick";

export const LATE_FEATURES = pickFeatures(
  import.meta.glob<Feature | readonly Feature[]>(["../**/*.late.feature.ts", "../../../places/levi/content/**/*.late.feature.ts"], {
    eager: true,
    import: "default",
  }),
);
