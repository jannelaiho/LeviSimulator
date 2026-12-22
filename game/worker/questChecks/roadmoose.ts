import { ROADMOOSE_QID, validRoadMoose } from "../../src/roadmoose/proto";
import { checkQuest } from "./registry";

checkQuest(ROADMOOSE_QID, (q) => validRoadMoose(q.op, q.data));
