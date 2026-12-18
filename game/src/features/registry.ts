import type { Feature } from "./context";

const modules = import.meta.glob<Feature | readonly Feature[]>(["../**/*.feature.ts", "../../../places/levi/content/**/*.feature.ts"], {
  eager: true,
  import: "default",
});

const isPack = (k: string) => k.includes("/places/");
const isStand = (k: string) => k.includes("/place/emptyContent/");

const sorted = Object.keys(modules).sort((a, b) => Number(isPack(a)) - Number(isPack(b)) || (a < b ? -1 : a > b ? 1 : 0));
const real = new Set(sorted.filter((k) => !isStand(k)).flatMap((k) => [modules[k]].flat().map((f) => f.id)));

export const FEATURES: readonly Feature[] = sorted.flatMap((k) => [modules[k]].flat().filter((f) => !isStand(k) || !real.has(f.id)));
