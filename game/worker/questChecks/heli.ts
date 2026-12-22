import { HELI_QID, validHeli } from "../../src/heli/proto";
import { checkQuest } from "./registry";

checkQuest(HELI_QID, (q) => validHeli(q.op, q.data, q.state, q.lastOut));
