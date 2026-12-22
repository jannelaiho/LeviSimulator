import type { Animal, AnimalKind } from "../forestLife";
import type { Coat } from "./coats";
import type { BeastKind } from "./list";
import type { BeastPose, solveBeast } from "./pose";

/** How a wild animal of the forest is drawn once it has a sculpted body. */
export interface ForestBeast {
  body: BeastKind;
  /** Fills `p` from the animal's state. Where it stands, its slope, roll and size are already handled. */
  pose(p: BeastPose, a: Animal, time: number): void;
  coat(a: Animal): Coat;
  wears?(a: Animal): number;
  solve?: typeof solveBeast;
}

/** One animal per line, each made in its own file: branches that each add one merge by keeping both. */
export const FOREST_BEASTS: Partial<Record<AnimalKind, ForestBeast>> = {};
