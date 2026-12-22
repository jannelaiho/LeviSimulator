import { RAVEN_COATS, RAVEN_RATE, ravenPose, solveRaven } from "../../npc/beast/raven";
import type { BeastShow } from "../beastShow";
import { birdActs } from "../birdActs";

export default { coats: RAVEN_COATS, solve: solveRaven, ...birdActs("raven", ravenPose, RAVEN_RATE) } satisfies BeastShow;
