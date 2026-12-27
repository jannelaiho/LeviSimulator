import type { Feature } from "./context";

export type FeatureModules = Record<string, Feature | readonly Feature[]>;

const isPack = (k: string) => k.includes("/places/");
const isStand = (k: string) => k.includes("/place/emptyContent/");

const atOnceName = (k: string) => k.replace(".late.feature.ts", ".feature.ts");

/** Which of two feature files is tried first at the start; a file that loads after the title counts under the name it would have without that. */
export const fileOrder = (a: string, b: string): number => Number(isPack(a)) - Number(isPack(b)) || (a < b ? -1 : a > b ? 1 : 0);

/** In the order they mount, each with its file, without the stand-ins of features the place pack has itself. */
export function pickFeatures(modules: FeatureModules): readonly Feature[] {
  const sorted = Object.keys(modules).sort((a, b) => fileOrder(atOnceName(a), atOnceName(b)));
  const real = new Set(sorted.filter((k) => !isStand(k)).flatMap((k) => [modules[k]].flat().map((f) => f.id)));
  return sorted.flatMap((k) =>
    [modules[k]]
      .flat()
      .filter((f) => !isStand(k) || !real.has(f.id))
      .map((f) => ({ ...f, file: atOnceName(k) })),
  );
}
