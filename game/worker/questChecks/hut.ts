import { HUT_QID, validHutCall } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(HUT_QID, (q) => validHutCall(q.op, q.data, q.state));
