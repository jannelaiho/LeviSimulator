import { PTARMIGAN_COATS, PTARMIGAN_RATE, ptarmiganPose, solvePtarmigan } from "../../npc/beast/ptarmigan";
import type { BeastShow } from "../beastShow";
import { birdActs } from "../birdActs";

export default { coats: PTARMIGAN_COATS, solve: solvePtarmigan, ...birdActs("ptarmigan", ptarmiganPose, PTARMIGAN_RATE) } satisfies BeastShow;
