import { maySpent, SPENT_QID } from "../../src/spentrockets/wire";
import { checkQuest } from "./registry";

checkQuest(SPENT_QID, (q) => maySpent(q.op, q.data, q.state));
