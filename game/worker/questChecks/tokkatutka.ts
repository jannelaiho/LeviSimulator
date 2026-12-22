import { TOKKA_QID, validTokka } from "../../src/tokkatutka/wire";
import { checkQuest } from "./registry";

checkQuest(TOKKA_QID, (q) => validTokka(q.op, q.data, q.state));
