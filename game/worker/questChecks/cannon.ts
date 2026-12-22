import { CANNON_QID, validHeapMark } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(CANNON_QID, (q) => validHeapMark(q.op, q.data));
