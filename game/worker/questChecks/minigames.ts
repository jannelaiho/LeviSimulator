import { ICEFISH_QID, MOLKKY_QID, validMinigame } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(MOLKKY_QID, (q) => validMinigame(MOLKKY_QID, q.op, q.data, q.sender, q.state));
checkQuest(ICEFISH_QID, (q) => validMinigame(ICEFISH_QID, q.op, q.data, q.sender, q.state));
