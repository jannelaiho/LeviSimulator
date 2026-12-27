import { mayTin, TIN_QID } from "../../src/newyeartin/wire";
import { checkQuest } from "./registry";

checkQuest(TIN_QID, (q) => mayTin(q.op, q.data, q.state));
