import { HUSKY_QID, validHusky } from "../../src/huskyrun/proto";
import { checkQuest } from "./registry";

checkQuest(HUSKY_QID, (q) => validHusky(q.op, q.data));
