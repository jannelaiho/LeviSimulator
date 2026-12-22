import { TOURS_QID, validTours } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(TOURS_QID, (q) => validTours(q.op, q.data, q.state));
