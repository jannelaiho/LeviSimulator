import { collectMinigames, type MinigameSpec } from "./registry";

export const specs = collectMinigames(
  import.meta.glob<MinigameSpec>(["./*.game.ts", "../../../places/levi/content/**/*.game.ts"], { eager: true, import: "default" }),
);
