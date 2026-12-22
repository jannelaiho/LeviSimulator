import { PEE_QID, validPee } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(PEE_QID, (q) => validPee(q.op, q.data, q.state, q.peeing));
