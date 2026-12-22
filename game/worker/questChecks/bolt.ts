import { BOLT_QID, validBolt } from "../../src/reindeerbolt/proto";
import { checkQuest } from "./registry";

checkQuest(BOLT_QID, (q) => validBolt(q.op, q.data));
