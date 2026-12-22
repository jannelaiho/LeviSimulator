/** Every animal with a sculpted body, one per line: branches that each add one merge by keeping both. */
export const BEAST_FILES = {
  reindeer: () => new URL("./reindeer.bin", import.meta.url).href,
  moose: () => new URL("./moose.bin", import.meta.url).href,
  bear: () => new URL("./bear.bin", import.meta.url).href,
  yeti: () => new URL("./yeti.bin", import.meta.url).href,
  husky: () => new URL("./husky.bin", import.meta.url).href,
};
export type BeastKind = keyof typeof BEAST_FILES;
export const BEASTS = Object.keys(BEAST_FILES) as BeastKind[];
