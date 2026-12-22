import { FIGHT_QID, SNOW_QID, validFight, validSnowball } from "../../src/snowball/proto";
import { checkQuest } from "./registry";

checkQuest(SNOW_QID, (q) => validSnowball(q.op, q.data, q.state));
checkQuest(FIGHT_QID, (q) => validFight(q.op, q.data, q.state));
