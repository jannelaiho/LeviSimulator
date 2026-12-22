import { HUNT_QID, validHunt } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(HUNT_QID, (q) => validHunt(q.op, q.data, q.state));
