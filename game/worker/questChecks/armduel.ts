import { ARM_QID, validArmDuel } from "../../src/net/protocol";
import { checkQuest } from "./registry";

checkQuest(ARM_QID, (q) => validArmDuel(q.op, q.data, q.sender, q.state));
