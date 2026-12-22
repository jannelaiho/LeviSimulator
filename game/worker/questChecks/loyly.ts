import { LOYLY_QID, validLoyly } from "../../src/interiors/loylyWire";
import { checkQuest } from "./registry";

checkQuest(LOYLY_QID, (q) => validLoyly(q.op, q.data, q.state));
