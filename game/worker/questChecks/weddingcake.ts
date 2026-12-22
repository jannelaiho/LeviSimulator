import { CAKE_QID, validCake } from "../../src/weddingCake/proto";
import { checkQuest } from "./registry";

checkQuest(CAKE_QID, (q) => validCake(q.op, q.data, q.state, q.lastOut));
