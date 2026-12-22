import { SHOTSKI_QID, validShotski } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(SHOTSKI_QID, (q) => validShotski(q.op, q.data, q.sender, q.state));
