import type { Feature } from "./context";

const modules = import.meta.glob<Feature | readonly Feature[]>(["../**/*.feature.ts", "../../../places/levi/content/**/*.feature.ts"], {
  eager: true,
  import: "default",
});

const isPack = (k: string) => k.includes("/places/");

export const FEATURES: readonly Feature[] = Object.keys(modules)
  .sort((a, b) => Number(isPack(a)) - Number(isPack(b)) || (a < b ? -1 : a > b ? 1 : 0))
  .flatMap((k) => modules[k]);
