import type { Euler, Vector3 } from "three";
import type { Animal, AnimalKind } from "../forestLife";
import { capercaillieCoat, capercailliePose, solveCapercaillie } from "./capercaillie";
import type { Coat } from "./coats";
import { jayCoat, jayPose, solveJay } from "./jay";
import type { BeastKind } from "./list";
import { owlCoat, owlPose, solveOwl } from "./owl";
import type { BeastPose, solveBeast } from "./pose";
import { FOX } from "./fox";
import { HARE } from "./hare";
import { WOLVERINE } from "./wolverine";
import { SQUIRREL } from "./squirrel";
import { SPITZ } from "./spitz";
import { ptarmiganCoat, ptarmiganPose, solvePtarmigan } from "./ptarmigan";
import { ravenCoat, ravenPose, solveRaven } from "./raven";

/** How a wild animal of the forest is drawn once it has a sculpted body. */
export interface ForestBeast {
  body: BeastKind;
  /** Fills `p` from the animal's state. Where it stands, its slope, roll and size are already handled. */
  pose(p: BeastPose, a: Animal, time: number): void;
  /** Metres an animal of size 1 covers in one stride at this speed, so that its planted feet do not slide. */
  stride?(v: number): number;
  coat(a: Animal): Coat;
  wears?(a: Animal): number;
  solve?: typeof solveBeast;
  /** Changes where the whole body is and how it leans, when the pose shows some of that itself. */
  place?(a: Animal, at: Vector3, lean: Euler): void;
}

/** One animal per line, each made in its own file: branches that each add one merge by keeping both. */
export const FOREST_BEASTS: Record<AnimalKind, ForestBeast> = {
  fox: FOX,
  hare: HARE,
  wolverine: WOLVERINE,
  squirrel: SQUIRREL,
  dog: SPITZ,
  ptarmigan: { body: "ptarmigan", pose: ptarmiganPose, coat: (a) => ptarmiganCoat(a.seed), solve: solvePtarmigan },
  jay: { body: "jay", pose: jayPose, coat: (a) => jayCoat(a.seed), solve: solveJay },
  raven: { body: "raven", pose: ravenPose, coat: (a) => ravenCoat(a.seed), solve: solveRaven },
  capercaillie: { body: "capercaillie", pose: capercailliePose, coat: (a) => capercaillieCoat(a.seed), solve: solveCapercaillie },
  owl: { body: "owl", pose: owlPose, coat: (a) => owlCoat(a.seed), solve: solveOwl },
};
