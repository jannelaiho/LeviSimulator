import { SPENT_QID, validSpent } from "../../src/spentrockets/wire";
import { checkQuest } from "./registry";

checkQuest(SPENT_QID, (q) => validSpent(q.op, q.data));
