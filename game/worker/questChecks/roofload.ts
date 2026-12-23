import { validTold } from "../../src/roofload/keep";
import { ROOF_QID, validRoof } from "../../src/roofload/wire";
import { checkQuest } from "./registry";

checkQuest(ROOF_QID, (q) => (q.op === "prog" ? validTold(q.data, q.state) : validRoof(q.op, q.data, q.state)));
