import { PROMISE_QID, validPromise } from "../../src/promises/wire";
import { checkQuest } from "./registry";

checkQuest(PROMISE_QID, (q) => validPromise(q.op, q.data));
