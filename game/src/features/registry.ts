/**
 * Every feature in the game: each `src/**\/*.feature.ts` file default-exports one (or an array). Adding a file
 * adds the feature; nothing here or in main.ts needs editing. Order is by path, which only breaks ties
 * between features that become ready at the same moment.
 */
import type { Feature } from "./context";

// import: "default" pulls in only each file's default export, not a module namespace object
const modules = import.meta.glob<Feature | readonly Feature[]>("../**/*.feature.ts", { eager: true, import: "default" });

export const FEATURES: readonly Feature[] = Object.keys(modules)
  .sort()
  .flatMap((k) => modules[k]);
