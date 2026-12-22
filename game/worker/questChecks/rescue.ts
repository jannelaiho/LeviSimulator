import { RESCUE_QID, validRescue } from "../../src/rescue/proto";
import { checkQuest } from "./registry";

checkQuest(RESCUE_QID, (q) => validRescue(q.op, q.data, q.state));
