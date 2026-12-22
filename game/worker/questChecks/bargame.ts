import { BARGAME_QID, validBarGame } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(BARGAME_QID, (q) => validBarGame(q.op, q.data, q.state));
