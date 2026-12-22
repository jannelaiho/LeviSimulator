import { CAPERCAILLIE_COATS, CAPERCAILLIE_RATE, capercailliePose, solveCapercaillie } from "../../npc/beast/capercaillie";
import type { BeastShow } from "../beastShow";
import { birdActs } from "../birdActs";

export default { coats: CAPERCAILLIE_COATS, solve: solveCapercaillie, ...birdActs("capercaillie", capercailliePose, CAPERCAILLIE_RATE) } satisfies BeastShow;
