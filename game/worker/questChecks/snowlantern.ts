import { LANTERN_QID, mayLantern } from "../../src/snowlantern/wire";
import { checkQuest } from "./registry";

checkQuest(LANTERN_QID, (q) => mayLantern(q.op, q.data, q.state));
