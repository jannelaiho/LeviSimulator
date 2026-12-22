import { ROOF_QID, validRoof } from "../../src/roofload/wire";
import { checkQuest } from "./registry";

checkQuest(ROOF_QID, (q) => validRoof(q.op, q.data, q.state));
