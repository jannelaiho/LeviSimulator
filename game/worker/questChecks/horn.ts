import { HORN_QID, validHorn } from "../../src/net/hornProto";
import { checkQuest } from "./registry";

checkQuest(HORN_QID, (q) => validHorn(q.op, q.data, q.state));
