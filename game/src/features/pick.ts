import type { Feature } from "./context";

export type FeatureModules = Record<string, Feature | readonly Feature[]>;

const isPack = (k: string) => k.includes("/places/");
const isStand = (k: string) => k.includes("/place/emptyContent/");

/** In the order they mount, without the stand-ins of features the place pack has itself. */
export function pickFeatures(modules: FeatureModules): readonly Feature[] {
  const sorted = Object.keys(modules).sort((a, b) => Number(isPack(a)) - Number(isPack(b)) || (a < b ? -1 : a > b ? 1 : 0));
  const real = new Set(sorted.filter((k) => !isStand(k)).flatMap((k) => [modules[k]].flat().map((f) => f.id)));
  return sorted.flatMap((k) => [modules[k]].flat().filter((f) => !isStand(k) || !real.has(f.id)));
}
