/** Every animal with a sculpted body, one per line: branches that each add one merge by keeping both. */
export const BEAST_FILES = {
  reindeer: () => new URL("./reindeer.bin", import.meta.url).href,
  moose: () => new URL("./moose.bin", import.meta.url).href,
  bear: () => new URL("./bear.bin", import.meta.url).href,
  yeti: () => new URL("./yeti.bin", import.meta.url).href,
  husky: () => new URL("./husky.bin", import.meta.url).href,
  fox: () => new URL("./fox.bin", import.meta.url).href,
  hare: () => new URL("./hare.bin", import.meta.url).href,
  wolverine: () => new URL("./wolverine.bin", import.meta.url).href,
  squirrel: () => new URL("./squirrel.bin", import.meta.url).href,
  spitz: () => new URL("./spitz.bin", import.meta.url).href,
  ptarmigan: () => new URL("./ptarmigan.bin", import.meta.url).href,
  jay: () => new URL("./jay.bin", import.meta.url).href,
  raven: () => new URL("./raven.bin", import.meta.url).href,
  capercaillie: () => new URL("./capercaillie.bin", import.meta.url).href,
  owl: () => new URL("./owl.bin", import.meta.url).href,
};
export type BeastKind = keyof typeof BEAST_FILES;
/** What the view behind the title screen and the arrival film can show. */
export const TITLE_BEASTS: readonly BeastKind[] = ["reindeer", "husky"];
export const BEASTS = Object.keys(BEAST_FILES) as BeastKind[];
