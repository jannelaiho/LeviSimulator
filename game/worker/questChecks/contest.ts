import { CONTEST_QID, validContest } from "../../src/events/contestWire";
import { checkQuest } from "./registry";

checkQuest(CONTEST_QID, (q) => validContest(q.op, q.data));
