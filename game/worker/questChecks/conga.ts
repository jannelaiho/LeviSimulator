import { CONGA_QID, validConga } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(CONGA_QID, (q) => validConga(q.op, q.data, q.sender, q.state));
