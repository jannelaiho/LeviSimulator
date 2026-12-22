import { OWL_COATS, OWL_RATE, owlPose, solveOwl } from "../../npc/beast/owl";
import type { BeastShow } from "../beastShow";
import { birdActs } from "../birdActs";

export default { coats: OWL_COATS, solve: solveOwl, ...birdActs("owl", owlPose, OWL_RATE, true) } satisfies BeastShow;
