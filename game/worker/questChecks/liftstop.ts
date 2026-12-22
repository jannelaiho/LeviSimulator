import { LIFTSTOP_QID, validLiftStop } from "../../src/liftStall/proto";
import { checkQuest } from "./registry";

checkQuest(LIFTSTOP_QID, (q) => validLiftStop(q.op, q.data, q.state));
