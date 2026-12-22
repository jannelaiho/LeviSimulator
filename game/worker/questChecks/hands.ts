import { HANDS_QID, validHands } from "../../src/hands/proto";
import { checkQuest } from "./registry";

checkQuest(HANDS_QID, (q) => validHands(q.op, q.data, q.state));
