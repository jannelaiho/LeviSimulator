import { JAY_COATS, JAY_RATE, jayPose, solveJay } from "../../npc/beast/jay";
import type { BeastShow } from "../beastShow";
import { birdActs } from "../birdActs";

export default { coats: JAY_COATS, solve: solveJay, ...birdActs("jay", jayPose, JAY_RATE) } satisfies BeastShow;
