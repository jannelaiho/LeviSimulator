import type { Feature } from "./context";
import { pickFeatures } from "./pick";

export const FEATURES = pickFeatures(
  import.meta.glob<Feature | readonly Feature[]>(
    ["../**/*.feature.ts", "../../../places/levi/content/**/*.feature.ts", "!../**/*.late.feature.ts", "!../../../places/levi/content/**/*.late.feature.ts"],
    { eager: true, import: "default" },
  ),
);
