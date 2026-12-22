import { AVANTO_QID, validAvanto } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(AVANTO_QID, (q) => validAvanto(q.op, q.data, q.sender, q.state));
