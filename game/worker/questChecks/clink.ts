import { CLINK_QID, validClink } from "../../src/clink/proto";
import { checkQuest } from "./registry";

checkQuest(CLINK_QID, (q) => validClink(q.op, q.data, q.sender, q.state));
