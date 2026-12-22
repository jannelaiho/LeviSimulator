import { FISHNET_QID, validNetLift } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(FISHNET_QID, (q) => validNetLift(q.op, q.data, q.state));
