import { RACE_QID, validRace } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(RACE_QID, (q) => validRace(q.op, q.data, q.sender, q.state));
