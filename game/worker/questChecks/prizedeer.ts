import { PRIZE_DEER_QID, validPrizeDeer } from "../../src/prizeDeer/wire";
import { checkQuest } from "./registry";

checkQuest(PRIZE_DEER_QID, (q) => validPrizeDeer(q.op, q.data));
